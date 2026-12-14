# Local OCR

Tesseract.js 5.1.1 and Tesseract.js-core 5.1.1 are distributed under the Apache License, Version 2.0. Their unmodified distributions are from the [Tesseract.js package](https://www.npmjs.com/package/tesseract.js/v/5.1.1) and the [Tesseract.js-core package](https://www.npmjs.com/package/tesseract.js-core/v/5.1.1). See LICENSE-JS.md, LICENSE-CORE.txt and the two BUNDLED notice files.

The English and Swedish recognition data are the integerized LSTM data distributed by [the English package](https://www.npmjs.com/package/@tesseract.js-data/eng/v/1.0.0) and [the Swedish package](https://www.npmjs.com/package/@tesseract.js-data/swe/v/1.0.0), version 1.0.0, in their `4.0.0_best_int` directories. They are derived from [Tesseract OCR's tessdata_best](https://github.com/tesseract-ocr/tessdata_best), under the Apache License, Version 2.0. The archive files are unmodified. The license text is included in LICENSE-CORE.txt.

The browser loads these assets from the application origin and performs OCR in a local worker.
