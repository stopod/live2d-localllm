# Phase 2 端末内推論

現在の USB 接続の構成図と使用技術は [システム構成と技術スタック](architecture.md) を参照。

[ADR-0001](adr/ADR-0001-android-first.md) に沿って、同じ VRM と日本語プロンプトで Nothing Phone 2a の 2B 級と 4B 級を比較する。

## 最初の構成

- モデルは [Qwen3.5-2B Q4_K_M の GGUF](https://huggingface.co/bartowski/Qwen_Qwen3.5-2B-GGUF)。
- `llama.rn` で CPU 4 スレッド、コンテキスト 2,048 トークン、生成は最大 128 トークン。初回送信時に読み込み、アプリを開いている間は再利用する。
- コンテキストに収まる範囲で直近の会話をモデルに送る。画面の履歴は保持する。

## モデルの配置

Windows でネイティブビルドする PowerShell では `$env:PYTHONUTF8 = '1'` を設定する。これにより、`llama.rn` のビルドで Python が UTF-8 のカーネルソースを読み込める。

Android development build を実機にインストールし、アプリを一度起動する。PowerShell から GGUF をアプリ専用のファイル領域に配置する。下記の `$model` は取得済みのファイルに合わせる。

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$model = 'C:\path\to\Qwen_Qwen3.5-2B-Q4_K_M.gguf'
& $adb push $model /data/local/tmp/vrm-chat-model.gguf
if ($LASTEXITCODE -ne 0) { throw 'GGUF の転送に失敗しました。' }
& $adb shell am force-stop com.stopo.vrmchat
& $adb shell "cat /data/local/tmp/vrm-chat-model.gguf | run-as com.stopo.vrmchat sh -c 'mkdir -p files && cat > files/chat-model.gguf.part'"
if ($LASTEXITCODE -ne 0) { throw 'GGUF のコピーに失敗しました。' }
$localHash = (Get-FileHash -LiteralPath $model).Hash
$deviceHash = ((& $adb shell run-as com.stopo.vrmchat sha256sum files/chat-model.gguf.part) -split '\s+')[0]
if ($localHash -ne $deviceHash) { throw '転送した GGUF のハッシュが一致しません。' }
& $adb shell run-as com.stopo.vrmchat mv files/chat-model.gguf.part files/chat-model.gguf
if ($LASTEXITCODE -ne 0) { throw 'GGUF を配置できませんでした。' }
& $adb shell rm /data/local/tmp/vrm-chat-model.gguf
```

アプリを起動すると、GGUF があれば「端末内モデル」、なければ「ダミー応答」と表示される。

## 初回の実機結果

Nothing Phone 2a で VRM を表示したまま、機内モードかつ Wi-Fi 無効で日本語の対話を確認した。開発ビルドは USB 経由の Metro を使用した。計測点は送信処理開始から、最初の空白以外の本文を JavaScript が受け取るまで。各条件は 1 回の測定。

| 入力 | モデル読み込み | 最初の本文 |
| --- | ---: | ---: |
| こんにちは | 5.47 秒 | 8.39 秒 |
| すきなたべものはなんですか | 読み込み済み | 2.44 秒 |

別の試行で停止後の再送も確認した。2B の日本語には不自然な箇所があった。4B 級と比較する際は同じ入力と表示条件を使い、初回と読み込み済みの時間、日本語の自然さ、連続利用時の描画と発熱を記録する。

## 2B と 4B の比較

同じ配布元の Q4_K_M を用い、CPU 4 スレッド、VRM 表示、機内モードかつ Wi-Fi 無効、USB 経由の Metro で揃えた。各モデルでアプリを再起動してから、「こんにちは」「すきなたべものはなんですか」「そのりょうりはいつどこたべたい」をこの順で送信する。質問への直接の答え、自然な日本語、前の回答を踏まえた返答を確認する。 [2B 配布元](https://huggingface.co/bartowski/Qwen_Qwen3.5-2B-GGUF) [4B 配布元](https://huggingface.co/bartowski/Qwen_Qwen3.5-4B-GGUF)

| モデル | 初回の最初の本文 | 2問目 | 3問目 | バッテリー温度の前後 |
| --- | ---: | ---: | ---: | --- |
| 2B、従来設定 | 8.27 秒 | 1.45 秒 | 2.90 秒 | 34 → 34 ℃ |
| 4B、従来設定 | 計測打ち切り | — | — | — |
| 4B、追加の重みバッファを無効化 | 30.26 秒 | 8.48 秒 | 14.78 秒 | 37 → 38 ℃ |

4B の従来設定では、最初の本文が出る前にアプリのスワップ使用量が約 2.7 GB に達した。 `no_extra_bufts: true` で再試行すると3問に返答した。測定時の開始温度が異なり、上の温度は短時間のバッテリー温度なので、長時間の発熱や描画性能の比較には使わない。

2B は好きな食べ物として「お茶碗」を挙げ、次の返答でもその話を続けた。4B は「うどん」と答えた一方、「こんばんは！こんにちは！」などの不自然な表現があり、読み込み済みでも返答開始は5秒を超えた。

比較直後は端末の既定を従来設定の 2B に戻した。4B はアプリ専用領域の `files/chat-model-4b.gguf` に保持した。

## LFM2.5-1.2B-JP-202606 の実機結果

公式 Q4_K_M（731 MB）を使い、Qwen と同じ3問を機内モード、VRM 表示、USB 経由の Metro で試した。モデル読み込みは 3.38 秒。最初の本文は初回 5.58 秒、2問目 0.48 秒、3問目 0.56 秒だった。各条件は1回の測定。

好きな食べ物には「たこ焼き」と答え、次の質問にも夕食時に居酒屋で食べたいと答えた。4問目でさっき好きだと言ったものを聞くと「寿司」と答えた。短い受け答えは改善した一方、前の発言を正確に覚える点には課題が残る。

実機の既定は LFM に切り替え、Qwen 2B と 4B はアプリ専用領域に保持した。 [Liquid AI の公式 GGUF](https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-202606-GGUF/tree/main)

### LFM Q4 と Q8 の比較

同じ4問を各量子化で2回ずつ試した。各回でアプリを再起動し、VRM を表示したまま機内モード、Wi-Fi 無効、USB 経由の Metro で計測した。OS のファイルキャッシュは消去していない。

| 量子化 | ファイルサイズ | 初回の最初の本文 | 読み込み後の最初の本文 |
| --- | ---: | ---: | ---: |
| Q4_K_M | 731 MB | 3.80〜5.58 秒 | 0.48〜0.65 秒 |
| Q8_0 | 1.25 GB | 5.32〜6.26 秒 | 0.50〜0.58 秒 |

前に好きだと言った食べ物を聞き直したところ、Q4 は2回とも別の料理に変わった。Q8 は1回目に「焼き魚」を拾ったが、話していない食事の体験を付け足した。2回目は「ご飯やスープ」から「山菜の煮物」に変わった。Q8 で会話のつながりが安定するかは、今回の試行では確認できなかった。

実機は Q4 を既定に戻した。Q8 はアプリ専用領域の `files/chat-model-lfm-q8.gguf` に保持した。

## 自宅 PC での推論に向けた計画

Phone 2a は VRM 表示とチャット操作を担当し、推論は自宅 PC の RTX 4060（8 GB）で行う。当面は承認済みの USB 接続を使い、推論サーバーは PC のループバックアドレスで待ち受ける。PC が起動していて推論サーバーが応答する間に使う。PC がスリープ中、またはサーバーに接続できない場合は、その状態を画面に表示し、PC の復帰後に手動で再送できるようにする。

1. PC で 8〜9B 級の4ビットモデルを動かし、LFM と同じ質問に加えて数分の雑談を試す。日本語の自然さ、口調、会話のつながり、返答開始時間を比較する。
2. アプリに OpenAI 互換のリモートプロバイダーを追加する。USB 経由で返答の順次表示、途中停止、感情タグによる表情切替、接続復帰後の再送を確認する。
3. テキストでの会話を確認した後、音声入出力と口パクに進む。

### RTX 4060 での初回検証

Windows 上の `llama.cpp` b13145（CUDA 12.4）で、Qwen3.5-9B Q4_K_M（6.17 GB）を使った。コンテキスト 2,048、同時1会話、思考無効、返答は最大128トークン。ローカルの OpenAI 互換 API を通し、端末と同じ4問に続けて、雨の日の過ごし方と短い励ましを聞いた。 [GGUF 配布元](https://huggingface.co/bartowski/Qwen_Qwen3.5-9B-GGUF/tree/main) [llama.cpp ビルド](https://github.com/ggml-org/llama.cpp/releases/tag/b13145)

- RTX 4060 に34/34層をオフロードした。実行中のGPU全体のVRAM使用は約6.5〜6.7 GiB、起動前との差は約5.3〜5.5 GiB。推論プロセスのRAMワーキングセットは約6.3 GiBだった。
- サーバーの起動から応答可能になるまで約3.6秒。起動済みサーバーへのPC内のリクエストでは、最初の本文まで約0.14〜0.34秒、応答完了まで約0.61〜2.19秒。スマホからLAN経由での時間は未計測。
- 既存プロンプトでは「特に何も好きじゃない」という返答を聞き直したときにも保持した。想定外の `[confused]` タグを出し、ひと言で励ましてほしいという依頼には長く答えた。
- キャラ設定に「たこ焼きが好き」と明記した試行では、質問と聞き直しの両方で「たこ焼き」と答えた。別の話題や励ましにもたこ焼きを持ち出した。各プロンプトは1回の試行で、設定を変えた版はアプリに適用していない。

### 自宅 PC モードの実機検証

Windows でアプリディレクトリから `llama-server` を起動する。現在の開発検証では PC 内に待受を限定し、Phone 2a は承認済みの USB 接続を使う。

```powershell
& .\.expo\llama-b13145\llama-server.exe --model .\.expo\Qwen_Qwen3.5-9B-Q4_K_M.gguf --alias vrm-chat --host 127.0.0.1 --port 8787 --ctx-size 2048 --parallel 1 --fit-target 512 --reasoning-budget 0 --no-ui --cors-origins localhost --no-cors-credentials
```

別のターミナルで接続先を指定して開発アプリを起動する。URL とモデル名を指定すると、画面右上に「自宅 PC」と表示される。設定は Metro の起動時に読み込まれる。

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:8787 tcp:8787
$env:EXPO_PUBLIC_LLM_BASE_URL = 'http://127.0.0.1:8787/v1'
$env:EXPO_PUBLIC_LLM_MODEL = 'vrm-chat'
npm.cmd start
```

- 開発ビルドと USB 転送で、Phone 2a 上の日本語ストリーミング、途中停止、表情切替、接続が切れたときの案内と復帰後の再送を確認した。再送でユーザーの発言が重複しないことも確認した。スマホで最初の本文を受信するまで 0.23〜0.42 秒だった。
- 自宅 LAN の試行では、サーバーは PC 内から応答したが、スマホからの TCP 接続はタイムアウトし、有線アダプターで対象パケットを観測できなかった。PC からスマホへの診断 TCP 接続もタイムアウトした。Windows には Phone 2a に絞った規則に加え、接続元を限定しない既存の `llama-server` 許可規則があった。LAN 側の待受は停止した。

機内モードかつ Wi-Fi 無効の Phone 2a で、USB 経由のみの対話を改めて確認した。VRM を表示したまま4ターン会話し、最初の本文は 0.26〜0.40 秒で届いた。その後、推論サーバーを実際に停止すると接続エラーと「再送」が表示された。PC 側でサーバーを再起動し、アプリを開き直さずに再送できた。発言の重複はなく、再送時の最初の本文は 0.61 秒。サーバーは `127.0.0.1` 待受を維持し、スマホの通信設定は復元した。会話では「焼き肉」をおおむね引き継いだものの、聞き直したときに「すきやき」とも言及した。

### 日本語の読み上げ

Phone 2a のチャットで、最新の返答を「読み上げ」ボタンから再生できるようにした。自宅 PC の返答本文を `expo-speech` から Android の日本語 TTS に渡す。Android 開発ビルドで、読み上げの開始・完了と操作による途中停止を、アプリと Android の音声トラックのログで確認した。実際の音量と聴感は端末側での確認が残る。

読み上げの開始通知を受けている間、VRM の口の表情 `aa` を周期的に動かす。完了、途中停止、エラーで値をゼロに戻す。Phone 2a で、発話中に口の形が変わり、途中停止後と自然完了後に閉じることを画面で確認した。

### VOICEVOX の読み上げ

冥鳴ひまりの「ノーマル」（スタイル ID 14）を使う。PC 内の VOICEVOX エンジンで返答本文から WAV を合成し、USB 経由で Phone 2a に送る。アプリの再生状態で口パクを制御する。

VOICEVOX エンジンは PC の `127.0.0.1:50021` で起動する。開発アプリを起動する前に、推論用に加えて音声合成用のポートを USB で転送し、Metro に接続先を渡す。

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:50021 tcp:50021
$env:EXPO_PUBLIC_VOICEVOX_URL = 'http://127.0.0.1:50021'
```

`EXPO_PUBLIC_VOICEVOX_URL` を指定しない開発環境では Android の端末音声を利用する。

Phone 2a で、自宅 PC の返答を冥鳴ひまりの声で再生し、再生中に口が開閉して完了と途中停止で閉じることを確認した。短い挨拶では、「読み上げ」を押してから再生が始まるまで約 0.5〜0.9 秒だった。

### 日本語の音声入力

「音声入力」ボタンで Android の端末内音声認識を開始する。最初にマイクの許可を求める。日本語モデルが未導入で認識サービスから通知された場合は「日本語モデルを準備」を表示する。認識結果はチャット欄に入り、編集してから送信できる。マイク音声は PC に転送しない。

Phone 2a でマイクを許可し、日本語の「こんにちは」が入力欄に入り、その後の送信で自宅 PC のモデルから返答が届いたことを確認した。この試行では端末内認識を指定した。機内モードでの音声入力の通し確認は未実施。
