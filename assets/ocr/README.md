# Offline OCR assets
The two bundled files are Tesseract fast LSTM traineddata from the official
https://github.com/tesseract-ocr/tessdata_fast repository (Apache License 2.0).
Retrieved from official raw `main` paths; exact SHA-256 pinned in source and
SHA256SUMS. The included license travels with the assets. No CDN fallback,
remote OCR service, or user screenshot upload is needed by the Tesseract adapter.
The Tesseract.js 7.0.0 dependency is installed from package-lock.json;
its own package licenses must be preserved in distribution.
