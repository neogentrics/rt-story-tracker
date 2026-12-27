# Picture books and short books (4.8)

Asked for on 26 December 2026: books without chapters, such as short children's books, with the writer choosing for each page
whether the words go under, over, around or on top of the picture.

## What is stored

No new tables. A book's details hold `form` ("" for chapters, "short" or "picture"), `trim`, `textSize` and `frontPages`. A
picture book's page is a chapter whose words are its body and whose `details` column holds `{ "page": { layout, picture, alt,
side, place, panel, fit, x, y, note } }`. `picture` is an attachment id; `x` and `y` are the point of the picture kept in view,
in percent. Schema version 18 only stops older versions opening a newer project.

The kinds, layouts and page numbering are in `src/shared/picture-book.js`. Page 1 is a right-hand page. A picture across two
pages starts on a left-hand page, with a blank page before it if needed.

## Printing

`src/main/export/picture-pdf.js` makes one sheet to a page, with 0.125 in bleed on the outside, top and bottom, words 0.5 in
inside the cut, and an even number of pages. Before saving it says which pictures are under 300 ppi at their printed size, which
pages have no picture or words, and when the book is under KDP's 24 pages.

## RT Press

A picture book and a short book are written as `.rtbook` format 2 (`src/main/export/rtbook.js`), which RT Press reads from
2.20.0 and older versions refuse. A picture book's sections are `page` sections (layout, document, image, fit, focus, box), with
`bundle.kind` "picture" and the page size and text size in `bundle.layout`. Fit "fill" is Press's "bleed" and "whole" is
"margins"; `x` and `y` become focus, from 0 to 1; place and side become the box. A short book goes as its chapter with no title
and `bundle.kind` "short". "Words around" is refused until RT Press can set it.

## Not tried

A printer's previewer has not seen an exported file, and no book has been printed.
