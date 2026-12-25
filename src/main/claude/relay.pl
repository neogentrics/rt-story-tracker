# The helper Claude starts on Linux and macOS to reach RT Story Tracker. It runs in the computer's own Perl, not in the app's own
# program, so nothing of the app is running while the app is closed. It passes each message to the open app, which answers it
# (server.js). While the app is closed it answers what Claude asks as it starts, and says so for the rest.
# It uses no module but Perl's own socket one: not every Linux comes with Perl's JSON reader.
use strict;
use warnings;
use IO::Socket::UNIX;

$SIG{PIPE} = 'IGNORE';
binmode STDIN;
binmode STDOUT;
$| = 1;
my $dir = shift @ARGV or die "No folder was given.\n";

sub text_of {
  my ($name) = @_;
  open my $file, '<:raw', "$dir/$name" or return undef;
  local $/;
  my $all = <$file>;
  close $file;
  return $all;
}

# The app's answer, or nothing where the app can't be reached. The message goes on as it came.
sub send_to_app {
  my ($line) = @_;
  my $info = text_of('connector.json');
  return undef unless defined $info;
  my ($endpoint) = $info =~ /"endpoint"\s*:\s*"((?:[^"\\]|\\.)*)"/;
  my ($token) = $info =~ /"token"\s*:\s*"((?:[^"\\]|\\.)*)"/;
  return undef unless defined $endpoint && defined $token;
  $endpoint =~ s/\\(.)/$1/g;
  my $socket = IO::Socket::UNIX->new(Peer => $endpoint) or return undef;
  print {$socket} '{"token":"', $token, '","mcp":', $line, "}\n";
  $socket->flush;
  my $reply = <$socket>;
  close $socket;
  return undef unless defined $reply && $reply =~ s/\n\z//;
  return $reply;
}

# Just enough of a JSON reader to find a message's own id and method. Each value comes back as it was written.
sub skip_string {
  my ($text) = @_;
  $$text =~ /\G"/gc or die "not JSON\n";
  while (1) {
    next if $$text =~ /\G[^"\\]+/gc;
    next if $$text =~ /\G\\./gcs;
    return if $$text =~ /\G"/gc;
    die "not JSON\n";
  }
}

sub skip_value {
  my ($text, $depth, $members) = @_;
  die "too deep\n" if $depth > 200;
  $$text =~ /\G\s+/gc;
  if (substr($$text, pos($$text) // 0, 1) eq '"') {
    skip_string($text);
  } elsif ($$text =~ /\G\{\s*/gc) {
    return if $$text =~ /\G\}/gc;
    while (1) {
      $$text =~ /\G\s+/gc;
      my $from = pos($$text) // 0;
      skip_string($text);
      my $key = substr($$text, $from + 1, pos($$text) - $from - 2);
      $$text =~ /\G\s*:\s*/gc or die "not JSON\n";
      my $start = pos($$text);
      skip_value($text, $depth + 1);
      $members->{$key} = substr($$text, $start, pos($$text) - $start) if $members;
      $$text =~ /\G\s+/gc;
      next if $$text =~ /\G,/gc;
      return if $$text =~ /\G\}/gc;
      die "not JSON\n";
    }
  } elsif ($$text =~ /\G\[\s*/gc) {
    return if $$text =~ /\G\]/gc;
    while (1) {
      skip_value($text, $depth + 1);
      $$text =~ /\G\s+/gc;
      next if $$text =~ /\G,/gc;
      return if $$text =~ /\G\]/gc;
      die "not JSON\n";
    }
  } else {
    $$text =~ /\G(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/gc or die "not JSON\n";
  }
}

sub closed_answer {
  my ($line) = @_;
  my %message;
  my $read = eval {
    my $text = $line;
    pos($text) = 0;
    skip_value(\$text, 0, \%message);
    die "not JSON\n" if substr($text, pos($text) // 0) =~ /\S/;
    1;
  };
  return '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}' unless $read;
  my $id = $message{id};
  return undef if !defined $id || $id eq 'null';
  my ($hello, $tools, $closed) = split /\n/, (text_of('claude-helper.txt') // '');
  my $method = $message{method} // '';
  $method =~ s/\\\//\//g;
  my $head = '{"jsonrpc":"2.0","id":' . $id . ',';
  return $head . '"result":' . $hello . '}' if $method eq '"initialize"';
  return $head . '"result":{}}' if $method eq '"ping"';
  return $head . '"result":' . $tools . '}' if $method eq '"tools/list"';
  return $head . '"result":' . $closed . '}' if $method eq '"tools/call"';
  return $head . '"error":{"code":-32601,"message":"Method not found"}}';
}

while (defined(my $line = <STDIN>)) {
  $line =~ s/\r?\n\z//;
  next unless $line =~ /\S/;
  my $reply = send_to_app($line) // closed_answer($line);
  print $reply, "\n" if defined $reply && $reply ne 'null';
}
