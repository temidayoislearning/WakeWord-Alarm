# Other people's work inside this module

## The natural voices
They are not in this repository. `android/natural-voice.gradle` downloads them when the app is built,
checks their SHA-256, and packs them into the app.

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

## Google's translator
`com.google.mlkit:translate` 17.0.3 and `com.google.mlkit:language-id` 17.0.6 translate an alarm's
words on the phone, under [Google's ML Kit terms](https://developers.google.com/ml-kit/terms) and its
[rules for showing translations](https://docs.cloud.google.com/translate/attribution). They ask that:
- "Translate with Google" is on what starts a translation, and Google's own badge, unchanged, is
  beside the result (`components/Translated.tsx`). Words someone has edited are their own.
- The notice in capitals can be read in the app, with a link to Google's service (Language > About
  translations), and the store description says Google Translate is used.
- People are told what ML Kit sends to Google: see PRIVACY.md and the store's Data safety answers.
- A language is downloaded over mobile data only if the user agrees, and removed when unused.
- It is used only on phones, tablets and computers, not in cars, TVs or speakers.

## Worth knowing
Supertone has ended development of Supertonic, so there will be no fixes or new voices. The engine is
still maintained. Newer engine versions no longer contain espeak-ng, whose GPL licence would apply to
the whole app: don't go back to a version before 2.0.
