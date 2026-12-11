# VRMチャットのシステム構成と技術スタック

現在の Android 開発ビルドでは、**Nothing Phone 2a が会話画面・VRM 描画・音声再生を担当し、自宅 PC が文章と音声を生成する**。スマホと PC の接続は USB に限定している。

## 構成図

左がスマホ、中央が USB のポート転送、右が自宅 PC。実線はチャットや読み上げで使う経路、点線は開発用の経路。

```mermaid
flowchart LR
    subgraph PHONE["① Nothing Phone 2a（Android）"]
        direction TB
        UI["チャット画面<br/>入力・送信・停止・再送"]
        MIC["Android SpeechRecognizer<br/>日本語の端末内音声認識"]
        APP["Expo / React Native<br/>会話履歴・キャラ設定・返答の整形"]
        PLAYER["Expo Audio<br/>WAV をスマホで再生"]
        VIEW["WebView / Three.js / three-vrm<br/>VRM の描画・表情・口パク"]
        ASSET["スマホ内のキャッシュ<br/>VRM と描画用 HTML"]

        UI -->|"送信・読み上げ"| APP
        UI -->|"音声入力を開始"| MIC
        MIC -->|"認識結果を入力欄に反映"| UI
        APP -->|"返答を順次表示"| UI
        APP -->|"WAV ファイル"| PLAYER
        APP -->|"表情の指示"| VIEW
        PLAYER -->|"再生状態をアプリ経由で通知"| VIEW
        ASSET -->|"ローカルファイルを読み込む"| VIEW
    end

    subgraph USB["② USB ケーブル（adb reverse）"]
        direction TB
        CHAT["8787 → 8787<br/>チャット API"]
        VOICE["50021 → 50021<br/>音声合成 API"]
        DEV["8085 → 8085<br/>開発用 Metro"]
    end

    subgraph PC["③ 自宅 PC（Windows）"]
        direction TB
        LLM["llama.cpp · 127.0.0.1:8787<br/>RTX 4060 で Qwen3.5-9B を実行"]
        TTS["VOICEVOX · 127.0.0.1:50021<br/>冥鳴ひまりの音声を CPU で合成"]
        METRO["Metro · 127.0.0.1:8085<br/>開発用の JavaScript とアセットを配信"]
    end

    APP <-->|"入力・履歴 ／ 返答の断片"| CHAT
    CHAT <--> LLM
    APP <-->|"返答本文 ／ WAV 音声"| VOICE
    VOICE <--> TTS
    METRO -.-> DEV
    DEV -.-> APP
    DEV -.-> ASSET
```

## USB 経由の通信

スマホと PC の `127.0.0.1` は、それぞれの機器自身を指す。`adb reverse` は、スマホ側の指定ポートへの接続を USB 経由で PC 側のポートに転送する。推論と音声合成のサーバーは PC 側のループバックアドレスで待ち受ける。

| 用途 | スマホからアクセスする先 | USB の転送先と処理 |
| --- | --- | --- |
| チャット | `http://127.0.0.1:8787/v1/chat/completions` | PC の同じポートで `llama.cpp` が文章を生成する |
| 読み上げ | `http://127.0.0.1:50021` | PC の同じポートで VOICEVOX が WAV を合成する |
| 開発用配信 | `http://127.0.0.1:8085` | PC の Metro が JavaScript と素材を開発ビルドへ届ける。ポートは起動時に変更できる |

### メッセージを送信する

1. スマホのアプリが、今回の入力・会話履歴・キャラへの指示を含む JSON を用意する。会話履歴は開いているアプリのメモリに保持する。
2. USB 経由で `llama.cpp` の OpenAI 互換 API に `POST` する。PC 上の Qwen3.5-9B が、生成した部分を SSE（Server-Sent Events）で順次返す。
3. スマホが本文を順次表示する。認識した `[happy]` などのタグは本文から取り除き、WebView に表情を指示する。
4. 接続できない場合はアプリにエラーを表示する。PC とサーバーの復帰後に手動で再送できる。

### 返答を読み上げる

1. スマホが最新の返答本文を VOICEVOX の `POST /audio_query` に送り、音声合成用の情報を受け取る。
2. スマホがその情報を `POST /synthesis` に渡し、PC が冥鳴ひまりの「ノーマル」（スタイル ID 14）で WAV を生成する。
3. スマホが WAV を一時ファイルに保存して再生する。再生状態を受け取った WebView が、発話中は VRM の `aa` 表情で口を開閉し、完了・停止時には閉じる。

## 技術スタック

| 場所 | 役割 | 技術・構成 |
| --- | --- | --- |
| Phone 2a | アプリ・チャット画面 | Expo SDK 58、React Native 0.88、React 19、TypeScript、Expo development build |
| Phone 2a | アバター描画 | `react-native-webview`、Three.js、`@pixiv/three-vrm`、利用者が用意する VRM |
| Phone 2a | HTTP・音声再生 | `expo/fetch` でストリームと WAV を受信し、`expo-file-system` と Expo Audio で端末上の WAV を再生 |
| Phone 2a | 音声入力 | `expo-speech-recognition` から Android SpeechRecognizer の日本語端末内認識を使用。認識した文を送信前の入力欄に反映 |
| PC | 文章生成 | `llama.cpp` b13145、CUDA 12.4、RTX 4060（8 GB）、Qwen3.5-9B Q4_K_M（GGUF）、コンテキスト 2,048 |
| PC | 音声合成 | VOICEVOX ENGINE 0.25.1（CPU）、冥鳴ひまり「ノーマル」 |
| PC・USB | 開発・接続 | Metro、esbuild（描画用 HTML の生成）、Android SDK・Gradle、ADB の `adb reverse` |

PC 接続を設定していない場合は、端末に GGUF があれば `llama.rn`、なければダミー応答を使う。VOICEVOX の接続先を設定していない場合は、`expo-speech` から Android の標準読み上げを使う。

起動方法と実機で確認した内容は [Phase 2 の記録](phase-2.md) を参照。
