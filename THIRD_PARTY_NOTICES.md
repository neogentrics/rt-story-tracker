# Third-party notices

RT Story Tracker includes the open-source components below. Each is licensed under its own terms, and nothing in the
app's [licence](LICENSE) limits your rights under them.

| Component | Used for | Licence |
|---|---|---|
| [Electron](https://www.electronjs.org/) and Chromium | The app itself | MIT and others. Installed copies include `LICENSE.electron.txt` and `LICENSES.chromium.html`. |
| [better-sqlite3-multiple-ciphers](https://github.com/m4heshd/better-sqlite3-multiple-ciphers) | Reading and writing the database | MIT, below |
| [SQLite3 Multiple Ciphers](https://github.com/utelle/SQLite3MultipleCiphers) | Encrypting the database | MIT |
| [SQLite](https://sqlite.org/) | The database | Public domain |
| [Tiptap](https://tiptap.dev/) | The editor | MIT, below |
| [ProseMirror](https://prosemirror.net/), with orderedmap, rope-sequence and w3c-keyname | The editor | MIT, below |
| [linkifyjs](https://linkify.js.org/) | Part of the editor kit | MIT, below |
| [electron-updater](https://www.electron.build/auto-update) and builder-util-runtime | Updating the app | MIT, below |
| [docx](https://github.com/dolanmiu/docx) | Word export | MIT, below |
| [pdf-lib](https://pdf-lib.js.org/) | Finishing print PDFs | MIT, below |
| [fflate](https://github.com/101arrowz/fflate) | Packing EPUB, Word and OpenDocument files | MIT, below |
| [jsdiff](https://github.com/kpdecker/jsdiff) | Comparing versions of a chapter, and changes from Claude | BSD 3-Clause, below |
| [Mammoth](https://github.com/mwilliamson/mammoth.js), with lop, duck, option and dingbat-to-unicode | Reading Word files | BSD 2-Clause, below |
| [JSZip](https://stuk.github.io/jszip/), pako, lie, immediate, setimmediate, readable-stream, string_decoder, safe-buffer, inherits, core-util-is, isarray, process-nextick-args and util-deprecate | Used by Mammoth to open Word files | MIT (JSZip chosen under MIT; pako also Zlib; inherits ISC), below |
| [xmldom](https://github.com/xmldom/xmldom), xmlbuilder, underscore, base64-js and argparse | Used by Mammoth | MIT, below |
| [sprintf-js](https://github.com/alexei/sprintf.js) | Used by argparse | BSD 3-Clause, below |
| [markdown-it](https://github.com/markdown-it/markdown-it), with linkify-it, mdurl, uc.micro and punycode.js | Reading Markdown | MIT, below |
| [parse5](https://github.com/inikulin/parse5) | Reading HTML | MIT, below |
| [entities](https://github.com/fb55/entities) | Used by parse5 and markdown-it | BSD 2-Clause, below |
| [fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser), with fast-xml-builder, strnum, anynum, is-unsafe, xml-naming, path-expression-matcher and @nodable/entities | Reading OpenDocument, EPUB and Scrivener files | MIT, below |
| [PDF.js](https://mozilla.github.io/pdf.js/) (pdfjs-dist) | Reading text from PDFs | Apache 2.0, below |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | The picture an authenticator app scans | MIT, below |
| Inter, Literata, Lora, EB Garamond, Atkinson Hyperlegible and Courier Prime, through [Fontsource](https://fontsource.org/) | Fonts for the page and the app | SIL Open Font License 1.1, below |
| [ONNX Runtime Web](https://onnxruntime.ai/), with onnxruntime-common | Running the natural voices | MIT, below |
| [Supertonic sample code](https://github.com/supertone-inc/supertonic), adapted | Read aloud's speech engine | MIT, below |
| **[LAME](https://lame.sourceforge.io/), as [lamejs](https://github.com/zhuker/lamejs) 1.2.1** | Making MP3 files | **GNU Lesser General Public License, version 3,** below |

## The MP3 encoder (LAME, as lamejs)

**RT Story Tracker uses the LAME MP3 encoder, in its JavaScript form, lamejs 1.2.1. LAME and lamejs, and their use here, are
covered by the GNU Lesser General Public License (LGPL), version 3.** Copyright © 1999–2008 Mark Taylor, Gabriel Bouvigne, Naoki
Shibata, Robert Hegemann and the other LAME authors. lamejs is a JavaScript port by its authors.

- **The licence texts** come with the app, as [`licences/LGPL-3.0.txt`](licences/LGPL-3.0.txt) and
  [`licences/GPL-3.0.txt`](licences/GPL-3.0.txt), which the LGPL builds on. In an installed copy they're in
  `resources/app.asar.unpacked/licences/`.
- **It's separate, and unchanged.** The app loads it only to write an MP3, from one file of its own, `lame.min.js`, exactly as
  published in the `lamejs` 1.2.1 package. Its readable source, `lame.all.js` from the same package, is beside it. In an installed
  copy both are in `resources/app.asar.unpacked/dist/renderer/` (inside the app's bundle on a Mac). The source is also at
  <https://github.com/zhuker/lamejs> and, for LAME itself, <https://lame.sourceforge.io/>.
- **You can replace it.** Put your own build, with the same interface, in place of `lame.min.js`, and the app uses yours. On a Mac,
  changing a file inside the app can mean the system asks you to allow the app again. An update puts the app's own file back.
- **Your rights with it.** Whatever else this app's [licence](LICENSE) says, you may modify the MP3 encoder, use your modified
  version with this app by replacing that file, and reverse engineer the app as far as you need to in order to debug your changes to
  the encoder.

## Read aloud's voices

**The voice model isn't part of the app, and isn't in the installer.** Supertonic 3 by Supertone Inc. is downloaded only if you ask
for the natural voices and agree to its terms, from Supertone's published repository
([supertone-oss-archive/supertonic-3](https://huggingface.co/supertone-oss-archive/supertonic-3), revision
`aafc6e32416a594460b32413efc49d7fe4ce6d46`). It's used under its own licence, the
[BigScience Open RAIL-M License](https://huggingface.co/supertone-oss-archive/supertonic-3/blob/aafc6e32416a594460b32413efc49d7fe4ce6d46/LICENSE),
including the use restrictions in its Attachment A. One of them is that sound you share must say clearly that a computer made it. A
copy of the licence is downloaded with the voices.

The speech engine, ONNX Runtime Web, is bundled into `dist/voice-worker.cjs`, with its WebAssembly files in `dist/voice/`. Those
files include other open-source libraries, listed in
[ONNX Runtime's third-party notices](https://github.com/microsoft/onnxruntime/blob/main/ThirdPartyNotices.txt).

### ONNX Runtime Web and onnxruntime-common

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### Supertonic sample code

Parts of the speech engine are adapted from Supertone's Node.js example (`nodejs/helper.js`, revision `aafc6e3`).

MIT License

Copyright (c) 2025 Supertone Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Smart search's model

**The model isn't part of the app, and isn't in the installer.** multilingual-e5-small, by Liang Wang and others, is
published under the MIT License ([intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small), which
declares `license: mit`). It's used here in the ONNX form published by Xenova
([Xenova/multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small), revision
`761b726dd34fb83930e26aab4e9ac3899aa1fa78`): `onnx/model_quantized.onnx` and `tokenizer.json`, the model's word list. They're
downloaded only if you turn smart search on and agree, each checked against a SHA-256 fingerprint built into the app. The
agreement window offers the licence before anything is downloaded. Neither publisher's page shows a separate copyright line, so
none is reproduced here: the licence is the one on those pages.

The same engine, ONNX Runtime Web, runs it, bundled into `dist/smart-worker.cjs` with its WebAssembly files in `dist/voice/`,
the same files read aloud uses. Its notice is under *Read aloud's voices*, above.

## Turning recordings into text

**The speech models aren't part of the app, and aren't in the installer.** Whisper is by OpenAI. A model is downloaded only if you ask for it and agree, from huggingface.co, and each file is checked against a fixed size and SHA-256. No sound or name is sent. It is one of two:

| Model | Where the files come from | Licence its page states |
|---|---|---|
| Whisper, base (about 78 MB) | [onnx-community/whisper-base](https://huggingface.co/onnx-community/whisper-base), revision `27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c` | Apache-2.0 |
| Whisper, small (about 250 MB) | [Xenova/whisper-small](https://huggingface.co/Xenova/whisper-small), revision `2d67713f236afa48a18992566e7647f6ca848e13` | Apache-2.0 |

Both are ONNX conversions of OpenAI's models. The Apache-2.0 licence is at [apache.org/licenses/LICENSE-2.0](https://www.apache.org/licenses/LICENSE-2.0). OpenAI publishes Whisper's code and models at [github.com/openai/whisper](https://github.com/openai/whisper) under the MIT licence; none of that code is copied here.

The same engine, ONNX Runtime Web, runs them, bundled into `dist/listen-worker.cjs` with its WebAssembly files in `dist/voice/`.

## better-sqlite3-multiple-ciphers

The MIT License (MIT)

Copyright (c) 2021 Mahesh Bandara Wijerathna
Copyright (c) 2017 Joshua Wise

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Tiptap, ProseMirror, linkifyjs, electron-updater, docx, pdf-lib, fflate and the MIT-licensed import libraries

The MIT License (MIT)

Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso
Copyright (c) 2014 Vitaly Puzrin, Alex Kocharin
Copyright (c) 2013-2019 Ivan Nikulin
Copyright (c) 2017 Amit Kumar Gupta
Copyright (c) 2009 Kazuhiko Arase
Copyright (c) 2021-2026 Natural Intelligence
Copyright 2019 - present Christopher J. Brody and other contributors
Copyright (c) 2016 Dolan  
Copyright (c) 2019 Andrew Dillon  
Copyright (c) 2026 Arjun Barrett  
Copyright (C) 2015-2017 by Marijn Haverbeke <marijn@haverbeke.berlin> and others  
Copyright (C) 2016 by Marijn Haverbeke <marijn@haverbeke.berlin>  
Copyright (C) 2016 by Marijn Haverbeke <marijn@haverbeke.berlin> and others  
Copyright (c) 2015 Loopline Systems  
Copyright (c) 2024 Nick Frasser  
Copyright (c) 2025, Tiptap GmbH

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## jsdiff

BSD 3-Clause License

Copyright (c) 2009-2015, Kevin Decker <kpdecker@gmail.com>
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Mammoth, lop, duck, option and dingbat-to-unicode

Copyright (c) 2013, Michael Williamson
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met: 

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer. 
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution. 

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## entities

Copyright (c) Felix Böhm
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS,
EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## sprintf-js

Copyright (c) 2007-present, Alexandru Mărășteanu <hello@alexei.ro>
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
* Redistributions of source code must retain the above copyright
  notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer in the
  documentation and/or other materials provided with the distribution.
* Neither the name of this software nor the names of its contributors may be
  used to endorse or promote products derived from this software without
  specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## PDF.js

Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

## Fonts

Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) Inter-Italic[opsz,wght].ttf: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)

Copyright 2017 The Literata Project Authors (https://github.com/googlefonts/literata) Literata-Italic[opsz,wght].ttf: Copyright 2017 The Literata Project Authors (https://github.com/googlefonts/literata)

Copyright 2011 The Lora Project Authors (https://github.com/cyrealtype/Lora-Cyrillic), with Reserved Font Name "Lora". Lora-Italic[wght].ttf: Copyright 2011 The Lora Project Authors (https://github.com/cyrealtype/Lora-Cyrillic), with Reserved Font Name "Lora".

Copyright 2017 The EB Garamond Project Authors (https://github.com/octaviopardo/EBGaramond12) EBGaramond-Italic[wght].ttf: Copyright 2017 The EB Garamond Project Authors (https://github.com/octaviopardo/EBGaramond12)

Copyright 2020 Braille Institute of America, Inc. AtkinsonHyperlegible-Italic.ttf: Copyright 2020 Braille Institute of America, Inc. AtkinsonHyperlegible-Bold.ttf: Copyright 2020 Braille Institute of America, Inc. AtkinsonHyperlegible-BoldItalic.ttf: Copyright 2020 Braille Institute of America, Inc.

Copyright 2015 The Courier Prime Project Authors (https://github.com/quoteunquoteapps/CourierPrime). CourierPrime-Italic.ttf: Copyright 2015 The Courier Prime Project Authors (https://github.com/quoteunquoteapps/CourierPrime). CourierPrime-Bold.ttf: Copyright 2015 The Courier Prime Project Authors (https://github.com/quoteunquoteapps/CourierPrime). CourierPrime-BoldItalic.ttf: Copyright 2015 The Courier Prime Project Authors (https://github.com/quoteunquoteapps/CourierPrime).

These fonts are licensed under the SIL Open Font License, Version 1.1. The licence is available with a FAQ at
<https://openfontlicense.org>. The fonts may be used, shared and bundled with software, and may not be sold by themselves.
