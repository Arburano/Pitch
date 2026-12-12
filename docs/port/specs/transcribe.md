# transcribe: спец перенесення

Джерело: `app/lib/pipeline/transcribe.dart` (Share-Archive). Тести: `app/test/fetch_test.dart` (група «fetch and transcribe steps», `parse`-тест Groq), `app/test/round5_test.dart` (група «no speech»). Фікстури: `docs/port/fixtures/transcribe.json`.

## Призначення

Крок `transcribe`: якщо fetch зберіг субтитри з мовленням, перетворює їх на `transcript.vtt`; інакше витягує аудіо (локальний файл або yt-dlp) і віддає його Groq Whisper, результат пише як `transcript.vtt` через `vault.saveTranscript`.

## Публічний API (TS-порт)

- `TranscribeRunner` (step `"transcribe"`), залежності: `vault`, `transcriber: Transcriber` (вже в `packages/providers/src/transcriber.ts`), `videos` (з `available: boolean` і `audioForTranscript(source, dir, onProgress?) → аудіофайл`), `staging` (тека), `hasKey(): Promise<boolean>`, `onProgress?(itemId, pct)`.
- `prepare()`: раз на прохід черги читає `hasKey()` у `keyReady`.
- `plan(entry)` → `Wait` | `Run` | `Skip(reason?)`. Логіка див. нижче.
- `run(entry)` → `void`. Пише транскрипт, або ставить статус `skipped` з помилкою, або кидає типізовану помилку.
- Константи: `noKey = "Add a Groq key in Settings to transcribe"`, `noSpeech = "No speech found"`. Це англійські рядки, що потраплять у `item.json` (див. ризики).
- Транскрайбер: `AudioFile{name, bytes}` → `Transcript{cues, language?}`; `maxBytes`; `extensions`. Помилки: `ProviderError` (QuotaExceeded, InvalidKey, MissingKey, NetworkError, BadResponse).
- Dart `DownloadFailed(msg)` у TS має стати окремою типізованою помилкою кроку (назву вибрати в порті; текст зберігається в `errors.transcribe`).

## Логіка plan (порядок перевірок)

1. `url != null` і `status.fetch` ∈ {pending, running, waiting_quota} → `Wait`.
2. Є media з роллю субтитрів → `Run` (без перевірки ключа, див. ризики).
3. `canGetAudio` = є media audio/video АБО (url парситься, `videos.available`, `prefersYtDlp(url)`, і (`kind == "video"` або `durationSec != null`)). Інакше `Skip` без помилки.
4. `!keyReady` → `Skip(noKey)`.
5. Інакше `Run`.

Вибір аудіо з локальних media: спочатку `audio`, потім video; у межах типу — менший `bytes` (null трактується як 0).

## Логіка run

1. Субтитри є і `hasSpeech(текст cue)` → `saveTranscript(id, toVtt(cues))` без `language`. Кінець.
2. Інакше: staging `audio-<itemId>/` (видалити, якщо є; створити), далі у `finally` видалити.
3. Аудіо: локальний файл, якщо `size ≤ maxBytes` і розширення в `extensions` → як є. Інакше: якщо `!videos.available` → помилка «This file is too large to transcribe on this device»; інакше `videos.audioForTranscript(path)`. Без локального файлу → `audioForTranscript(url)`.
4. Якщо аудіо `> maxBytes` → помилка «Too long for free transcription (over 25 MB of audio, about 1.5 hours)».
5. `transcriber.transcribe(audio)`. Якщо cues порожні або `!hasSpeech` → `setStep(id, "transcribe", "skipped", error=noSpeech)`, VTT не пишеться.
6. Інакше `saveTranscript(id, toVtt(cues), language)`.

## Стан і побічні ефекти

- Читає: `media[].absolutePath`, `status.fetch`, `kind`, `durationSec`, `url`; файл субтитрів (VTT).
- Пише: `transcript.vtt` (через `vault.saveTranscript`); `language` → `source.language` у `item.json`; при порожньому мовленні — `status.transcribe = skipped` + `errors.transcribe`.
- Тимчасово: `staging/audio-<id>/` (до 25 MB аудіо), прибирається завжди.
- Мережа: yt-dlp (витяг аудіо з URL, з `onProgress`); Groq Whisper через транскрайбер (rate limiter провайдера: 20/хв, 2000/добу).
- Статус `running`: `marksRunning = true` (ставить ядро черги). `skipsPrivate = true`: приватні записи не йдуть на Groq (перевіряє ядро, не цей файл).

## Ліміти і chunking

- Ліміт `maxBytes` = 25 MiB (Groq free). Розбиття (chunking) у Dart-коді НЕМАЄ: завеликий файл відхиляється помилкою.
- Замість розбиття, локальний файл, що не проходить, перекодовується yt-dlp у аудіо (зменшує розмір). Якщо знову > ліміту → «Too long» (≈1.5 год аудіо).
- Допустимі розширення визначає `GroqTranscriber.extensions`; у тесті фейк має `.mp3`, `.mp4`.

## Dart-тести (покриття, по одному рядку)

- Відео-посилання: fetch дає субтитри, transcribe ставить `done` з текстом субтитрів, транскрайбер не викликається (`fetch_test`).
- Без ключа: `skipped` з `noKey`; після збереження ключа: `done`, 1 виклик, `source.language = en`.
- Елемент без посилання: fetch і transcribe `skipped` одразу.
- `hasSpeech`: музичні маркери й галюцинації Whisper («Thank you.», «Продолжение следует...», «Ah you») не є мовленням; українська фраза є.
- Groq `verbose_json`: мова «Ukrainian» → `uk`; сегменти з пробілами-only відкидаються; `end` у мс.
- Groq відкидає сегменти з `no_speech_prob` 0.8/0.95 → cues порожні.
- Пост без відео: fetch іде у сторінку, transcribe не `failed` (`fetch_test`).
- Quota → `waiting_quota`: тест лише для enrich (`enrich_test`), для transcribe окремого тесту немає.
- НЕ покрито Dart-тестами: `maxBytes`-відмова, `Too long`, порожній транскрипт з `noSpeech` у transcribe, вибір аудіо за розміром, `Wait` при busy fetch.

## Залежності (ID з MAP.md уточнити)

- fetch: статус `fetch`, субтитри (`subtitles`-media), відео/аудіо media, `source.info.json`.
- enrich: читає `transcript`, має readiness `noSpeech`.
- vault / vtt: `saveTranscript`, `setStep`, `parseVtt`, `toVtt`, `hasSpeech`, `Cue`.
- providers: `transcriber.ts` (готово), `errors.ts`, `http.ts`.
- downloaders: `VideoDownloader` (yt-dlp), `prefersYtDlp`, `YtDlp.collect`.
- pipeline core: `StepQueue`, `StepPlan` (Wait/Run/Skip), поведіння при QuotaExceeded.

## Що НЕ можна перенести 1:1

- yt-dlp і витяг аудіо: нативно (youtubedl-android на Android, потік Rust на десктопі). Відправка аудіо на транскрипцію — фонова задача `transcribe_upload` у `plugins/background` (foreground service), а не WebView.
- Dart `File` → `AudioFile{bytes}`: читання до 25 MB у пам'ять WebView ризикове. Передавати шлях, а не байти, або стримити нативно.
- HTTP до Groq і yt-dlp: тільки через `HttpClient` (tauri-plugin-http), без `fetch` з UI (CORS).
- Staging-тека: через адаптер `platform/fs`, не напряму.
- Рядки помилок англійські й записуються у дані (`errors.transcribe`). Для UI треба код помилки або локалізація; текст у `item.json` не міняти без `schemaVersion`.

## Ризики порту

- Гілка субтитрів без мовлення падає в транскрипцію без перевірки ключа (plan повертає `Run` до перевірки ключа). Порт має перевіряти ключ у `run` і давати `MissingKey` → `skipped(noKey)`, а не помилку.
- `skipped` через відсутність ключа має перепланувати крок після збереження ключа (Dart-тест це очікує).
- `null` bytes у сортуванні аудіо трактуються як 0; не змінювати без причини.
- Розширення `.mp4` для Groq: реальний список з `GroqTranscriber.extensions`, не з тестового фейка.
