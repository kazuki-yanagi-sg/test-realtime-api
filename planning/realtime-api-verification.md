# Realtime API 検証用UI 実装計画

## 目的
OpenAI Realtime API の使用感を検証するための簡易的なWebベースのUIを作成する

## 参考文献
- https://qiita.com/nxted_sapporo/items/55ac6eaba74e530ec056
- https://qiita.com/cactaceae/items/3ead64a29622b28433eb

## 技術スタック

### フロントエンド
- [ ] HTML/CSS/JavaScript（Vanilla JS）
- [ ] Web Audio API（マイク入力）
- [ ] WebSocket（Realtime API接続）

### バックエンド
- [ ] Node.js + Express
- [ ] @openai/realtime-api-beta
- [ ] WebSocket Server

## 実装チェックリスト

### 1. プロジェクトセットアップ
- [x] package.jsonの作成
- [x] 必要な依存パッケージのインストール
  - [x] express
  - [x] ws（WebSocket）
  - [x] @openai/realtime-api-beta
  - [x] dotenv（環境変数管理）
  - [x] jest（テスト用）
  - [x] supertest（APIテスト用）
- [x] .envファイルの作成（OPENAI_API_KEY設定）
- [x] .gitignoreの作成

### 2. ディレクトリ構造の作成
- [x] /src - ソースコード
- [x] /src/server - サーバーコード
- [x] /src/client - クライアントコード
- [x] /tests - テストコード
- [x] /public - 静的ファイル

### 3. サーバーサイド実装（TDD）

#### 3.1 基本サーバー
- [x] Expressサーバーのセットアップテスト作成
- [x] Expressサーバーの実装
- [x] テスト実行・検証

#### 3.2 WebSocketサーバー
- [x] WebSocketサーバーのセットアップテスト作成
- [x] WebSocketサーバーの実装
- [x] テスト実行・検証

#### 3.3 Realtime API接続
- [ ] Realtime APIクライアント初期化のテスト作成
- [x] Realtime APIクライアントの実装
- [ ] テスト実行・検証

#### 3.4 音声データ処理
- [x] 音声データ受信処理のテスト作成
- [x] Int16Array → ArrayBuffer 変換処理の実装（DataView使用）
- [x] テスト実行・検証
- [x] 音声データ送信処理のテスト作成
- [x] PCM形式での音声データ送信の実装
- [x] テスト実行・検証

### 4. クライアントサイド実装（TDD）

#### 4.1 基本UI（音声ベース特化）
- [x] HTMLファイルの作成
- [x] CSSスタイリング
- [ ] UIコンポーネントのテスト作成（DOM操作）
- [x] UIコンポーネントの実装（テキスト入力なし・音声のみ）
- [ ] テスト実行・検証

#### 4.2 WebSocket接続
- [ ] WebSocket接続処理のテスト作成
- [x] WebSocket接続の実装
- [ ] テスト実行・検証

#### 4.3 マイク入力処理
- [ ] Web Audio API セットアップのテスト作成
- [x] マイク入力取得の実装
- [ ] テスト実行・検証
- [ ] 音声データエンコードのテスト作成
- [x] PCM形式への変換実装
- [ ] テスト実行・検証

#### 4.4 音声出力処理
- [ ] 音声再生処理のテスト作成
- [x] AudioContextを使用した再生実装
- [ ] テスト実行・検証

### 5. 統合テスト
- [ ] E2Eテストシナリオの作成
- [ ] クライアント-サーバー間通信テスト
- [ ] Realtime API連携テスト（モック使用）
- [ ] 実際のRealtime APIでの動作確認

### 6. ドキュメント
- [x] README.md作成（セットアップ手順）
- [x] 環境変数の設定方法
- [x] 使用方法の説明

## 実装の重要ポイント

### 音声フォーマット
- サンプルレート: 24kHz
- ビット深度: 16bit
- チャンネル: モノラル
- フォーマット: PCM

### エンディアン処理
- Int16Array → ArrayBuffer 変換時はDataViewを使用
- リトルエンディアン形式で処理

### Realtime API
- `openaiClient.connect()` で初期化
- `sendUserMessageContent()` でテキスト送信
- `conversation.updated` イベントで音声データ受信
- 音声入力後は `audio_end` メッセージで `createResponse()` を実行しレスポンス生成をトリガーする

## セキュリティ考慮事項
- [x] API Keyは環境変数で管理
- [x] .envファイルは.gitignoreに追加
- [x] クライアント側にAPI Keyを露出させない

## 完了条件
- [ ] すべてのテストがパス（単体テストは一部完了、統合テストは未実施）
- [ ] Realtime APIとの音声対話が動作する（実機テスト未実施）
- [ ] UIから録音→送信→応答受信→再生の流れが完動する（実機テスト未実施）

## 現在の状態
- 基本実装は完了
- 音声ベース特化UIに変更済み（テキスト入力削除）
- ScriptProcessorNode → AudioWorkletNode に変更（非推奨警告解消）
- WebSocket経路の音声送受信をJestで検証済み
- 録音停止時にサーバーへ音声終了を通知しレスポンス生成を確実化
- 実際のRealtime API接続テストが未実施
- 統合テストが未実施

## 更新履歴
- 2025-10-28: AudioWorkletNode実装（audio-processor.js追加）
- 2025-10-28: テキスト入力削除、音声ベース特化に変更
- 2025-10-28: 基本実装完了
