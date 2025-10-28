# Realtime API 検証用UI

OpenAI Realtime APIの使用感を検証するための簡易的なWebアプリケーションです。

## 参考文献

- [OpenAI Realtime APIの実装ガイド](https://qiita.com/nxted_sapporo/items/55ac6eaba74e530ec056)
- [参考記事2](https://qiita.com/cactaceae/items/3ead64a29622b28433eb)

## 機能

- Realtime APIへの接続/切断
- **音声ベースのAI会話**（テキスト入力なし）
- マイク入力による音声送信（PCM 24kHz, 16bit, モノラル）
- 音声応答の受信と自動再生
- リアルタイムログ表示

## 技術スタック

### サーバーサイド
- Node.js
- Express（HTTPサーバー）
- WebSocket（ws）
- @openai/realtime-api-beta

### クライアントサイド
- Vanilla JavaScript
- Web Audio API
- WebSocket API

## セットアップ

### 1. 依存パッケージのインストール

```bash
npm install
```

### 2. 環境変数の設定

`.env`ファイルが既に存在します。OpenAI API Keyが設定されていることを確認してください。

```env
OPENAI_API_KEY=your_openai_api_key_here
PORT=3000
```

### 3. アプリケーションの起動

```bash
npm start
```

開発モード（ファイル変更時に自動再起動）：

```bash
npm run dev
```

### 4. ブラウザでアクセス

```
http://localhost:3000
```

## 使用方法

1. ブラウザで `http://localhost:3000` にアクセス
2. 「接続」ボタンをクリックしてRealtime APIに接続
3. 「会話開始」ボタンでマイク入力を開始（ブラウザのマイク許可が必要）
4. マイクに向かって話すとAIが応答します
5. AIからの応答がログに表示され、音声応答は自動再生されます
6. 「会話停止」ボタンで録音を停止
7. 「切断」ボタンで接続を終了

**注意**: このアプリは音声ベースの会話に特化しています。テキスト入力機能はありません。

## テスト

```bash
npm test
```

テスト監視モード：

```bash
npm run test:watch
```

## プロジェクト構造

```
.
├── src/
│   ├── server/
│   │   ├── app.js          # Expressアプリケーション
│   │   ├── websocket.js    # WebSocketサーバーとRealtime API連携
│   │   └── index.js        # エントリーポイント
│   └── client/             # （予約済み）
├── public/
│   ├── index.html          # メインHTML
│   ├── style.css           # スタイルシート
│   └── app.js              # クライアントサイドJavaScript
├── tests/
│   └── server.test.js      # サーバーテスト
├── planning/
│   └── realtime-api-verification.md  # 実装計画
├── package.json
├── jest.config.js
├── .env
└── README.md
```

## 実装のポイント

### 音声フォーマット

- **サンプルレート**: 24kHz
- **ビット深度**: 16bit
- **チャンネル**: モノラル
- **フォーマット**: PCM

### エンディアン処理

参考記事の通り、Int16Array → ArrayBuffer 変換時はDataViewを使用してリトルエンディアン形式で処理しています。

```javascript
function convertInt16ArrayToBuffer(int16Array) {
  const buffer = new ArrayBuffer(int16Array.length * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < int16Array.length; i++) {
    view.setInt16(i * 2, int16Array[i], true); // true = リトルエンディアン
  }

  return buffer;
}
```

### Realtime API イベント

- `conversation.updated`: 音声・テキスト応答の受信
- `error`: エラーハンドリング

## セキュリティ

- API Keyは環境変数で管理
- `.env`ファイルは`.gitignore`に追加済み
- クライアント側にAPI Keyは露出しない

## 注意事項

- Realtime APIはベータ版のため、仕様が変更される可能性があります
- マイク使用にはHTTPS接続が推奨されます（開発環境ではlocalhostで動作）
- ブラウザでマイクのアクセス許可が必要です

## トラブルシューティング

### マイクが動作しない
- ブラウザのマイク許可を確認
- HTTPSまたはlocalhostでアクセスしているか確認

### API接続エラー
- `.env`ファイルのOPENAI_API_KEYが正しく設定されているか確認
- OpenAI APIの利用可能残高を確認

### 音声が再生されない
- ブラウザの音声出力設定を確認
- AudioContextがユーザー操作後に初期化されているか確認
