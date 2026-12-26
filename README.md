# Ensaia

**[Open the page](https://mapalmeira.github.io/ensaia/)**

A web page for practising piano scores with a digital piano connected by USB. Open a score (`.musicxml`, `.xml` or `.mxl`), and the music slides under a fixed line while the page follows what you play through MIDI. The keyboard at the bottom shows the keys to press, plain blue for the right hand and striped orange for the left, with the fingers when the score has them; [Dedilha](https://mapalmeira.github.io/dedilha-web/) can add them to a score that has none. The score is never uploaded.

**Play through** runs the whole piece and marks the notes played and missed. **Train** goes through it in sections of a few bars. The music first waits at every note until you find the right keys, and then the section is repeated in time. With too many errors the section starts again; otherwise practice moves on to the next one.

The speed can be lowered to 25%, each hand can be practised alone, and repeats are played as written. To go to another place, drag the music, or click a section in the bar above it. The space bar starts and pauses, and the arrow keys move by one section.

The page makes no sound of its own. It works in current versions of Firefox, Chrome and Edge, and in Chrome on Android with a USB adapter, best with the phone on its side. Browsers on iPhone and iPad have no access to MIDI.

## Running it locally

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>; opening `index.html` directly from the disk does not work. Browsers allow MIDI only on `localhost` and on pages served through HTTPS.

## How it works

The page is static and needs no build. [Verovio](https://www.verovio.org) engraves the score as one long line, and `js/strip.js` moves it. `js/score.js` reads the notes and tempos, `js/repeats.js` writes out the repeats, and `js/practice.js` holds the rules of practising, independent of the page: for example, a note is in time when it is played at most a quarter of a second early or late. `js/app.js` connects these to the page and to the piano.

## Tests

With Node.js:

```bash
node --test tests/*.test.mjs
```

## Licence

Copyright © 2026 Matheus Palmeira Leite Rocha. The code is released under the GNU Affero General Public License, version 3; see [LICENSE](LICENSE).

`vendor/verovio` contains Verovio 6.5.0, unmodified from its npm package and released under the [LGPL, version 3](vendor/verovio/COPYING.LESSER). Its source code is at [rism-digital/verovio](https://github.com/rism-digital/verovio/tree/version-6.5.0).
