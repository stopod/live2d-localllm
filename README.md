# VRMチャット

Android で VRM アバターと日本語で会話する開発プロジェクトです。検証済みの USB 構成では、スマホが画面・描画・音声再生を担当し、Windows PC が LLM の推論と VOICEVOX の音声合成を担当します。

- [システム構成と技術スタック](docs/architecture.md)
- [Android 開発ビルドの手順](docs/phase-1.md)
- [USB 接続と推論・音声の検証記録](docs/phase-2.md)

## 起動

Node.js 24、JDK 17、Android SDK を用意し、USB デバッグを許可した Android 端末を接続します。使用権限のある VRM を `app/assets/avatar.vrm` に配置してから、プロジェクトルートで次を実行します。

```powershell
cd app
npm.cmd ci
$env:PYTHONUTF8 = '1'
npm.cmd run android -- --device
```

最初はダミー応答で画面を確認できます。PC 推論や VOICEVOX を使う場合は、[USB 接続の設定](docs/phase-2.md#自宅-pc-モードの実機検証)を参照してください。VRM、GGUF、ローカル設定は各自の環境に用意します。

https://github.com/user-attachments/assets/6df9a4b9-1d5e-4352-9656-404b3c049361


