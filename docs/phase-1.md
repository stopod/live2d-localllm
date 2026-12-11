# Phase 1 作業計画

[ADR-0001](adr/ADR-0001-android-first.md) の完了条件を Nothing Phone 2a で確認する。

- [x] Expo development build を実機にインストールし、Metro 経由で起動画面と変更の反映を確認する。
- [x] WebView で手持ちの VRM をローカル資産から読み込み、上半身表示、まばたき、ボタンによる表情切替を確認する。WebView の再作成後も操作でき、読み込み失敗を画面で確認できるようにする。
- [x] ダミープロバイダーで日本語の返答を順次表示する。応答の途中停止と、停止後の再送を確認する。
- [x] 分割された感情タグが本文に表示されず、対応する表情に切り替わることを確認する。描画用の外部ホストや LLM サーバーを使わず、実機で一連の操作を確認する。

## 開発ビルドの起動

Windows に Node.js、JDK と Android SDK を用意する。[Expo の Windows 環境構築手順](https://docs.expo.dev/get-started/set-up-your-environment/?buildEnv=local&mode=development-build)

Nothing Phone 2a で USB デバッグを有効にして PC に接続し、端末で接続を許可する。プロジェクトルートから以下を実行する。

```powershell
cd app
npm.cmd ci
npm.cmd run android -- --device
```

起動後、「VRMチャット」にアバターが表示される。インストール済みの development build に対して Metro を再起動する場合は `npm.cmd start` を使う。

## VRM ビューア

`npm.cmd run android` と `npm.cmd start` は起動前にビューアをビルドする。使用できる VRM を `app/assets/avatar.vrm` として配置する。別のファイルを使う場合は PowerShell で `$env:VRM_MODEL_PATH = 'C:\path\to\avatar.vrm'` を設定する。ビューアのコードを変更したときは `npm.cmd run prepare:viewer` で再生成できる。VRM と `app/assets/viewer/` の生成物は Git の追跡対象外とする。

開発中は Metro がアセットを端末に届ける。WebView は端末にキャッシュした HTML と VRM を読み込む。Nothing Phone 2a で上半身表示、まばたき、笑顔への切替、再読み込み後の表情操作、不正な VRM でのエラー表示を確認した。`文化的な生活.vrm` では「驚き」のボタンは無効になる。

## テキストチャット

Nothing Phone 2a の日本語 IME で入力して送信し、ダミーの日本語応答を確認した。応答を停止すると表示済みの部分が履歴に残り、その後のメッセージも送信できる。`20260107.vrm` では `[ha` と `ppy]` が別々に届いても本文に現れず、笑顔に切り替わることを確認した。タグの途中で停止したときもタグの断片は表示されない。通し確認は USB 経由の Metro 接続で行った。
