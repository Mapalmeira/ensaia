# Ensaia

**[Open the page](https://mapalmeira.github.io/ensaia/)**

Ensaia is a web page for practising piano scores. It opens a MusicXML file, follows what is played on a digital piano connected by USB, and repeats each passage until it is learned: first waiting for the right notes, then in time. The score is never uploaded.

The piano connection works in Firefox, Chrome and Edge on a computer, and in Chrome on Android with a USB adapter. Browsers on iPhone and iPad do not support it.

## Running it locally

```bash
python3 -m http.server 8000
```

The page is then at <http://localhost:8000>.

## Licence

Copyright © 2026 Matheus Palmeira Leite Rocha, under the [GNU AGPL, version 3](LICENSE). The directory `vendor/verovio` contains an unmodified copy of [Verovio 6.5.0](https://github.com/rism-digital/verovio/tree/version-6.5.0), under the [GNU LGPL, version 3](vendor/verovio/COPYING.LESSER).
