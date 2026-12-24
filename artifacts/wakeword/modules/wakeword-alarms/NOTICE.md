# Other people's work inside this module

The natural voices are not in this repository. `android/natural-voice.gradle` downloads them when
the app is built, checks their SHA-256, and packs them into the app.

| What | Made by | Licence |
|---|---|---|
| Supertonic 3, the voice model ([source](https://huggingface.co/supertone-oss-archive/supertonic-3)) | Supertone Inc. Changed: reduced to int8 by the sherpa-onnx project | BigScience Open RAIL-M |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 2.0.4, the engine that runs it | The k2-fsa project | Apache 2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime), inside sherpa-onnx | Microsoft | MIT |

## What the Open RAIL-M licence asks of us
It allows free and commercial use, for good. In return (paragraphs 4 and 5):
- Everyone who gets the voices gets the licence and is told its use restrictions apply. The app does
  this under Voice > Voice licence (`lib/voiceLicence.ts`, word for word). Any future terms of use
  must include paragraph 5 and Attachment A.
- Speech must be recognisable as computer-made. The Voice page says so.
- Changes to the model must be stated, as in the table above.

Supertone has ended development of Supertonic, so there will be no fixes or new voices. The engine is
still maintained. Newer engine versions no longer contain espeak-ng, whose GPL licence would apply to
the whole app: don't go back to a version before 2.0.
