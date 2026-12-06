# SIN-Transition-Studio

ブラウザで動くトランジション制作アプリ（OBS Stinger Transition 向け）。
カラーパレットとテーマを選ぶだけで、透過付きのトランジション動画を生成・書き出しできます。

**▶ アプリを開く：https://ibaran1um.github.io/SIN-Transition-Studio/**

## 製作者
- シナヰ（[@snw5574](https://x.com/snw5574)）
- いばらにうむ（[@IbaraTamaki](https://x.com/IbaraTamaki)）
- 九十九ヌイ（[@Nui_2929](https://x.com/Nui_2929)）

## ローカルでの動かし方
オンラインで使う場合は、インストールは不要です。上のURLから開いてください。

- ES Modules を使うため、`index.html` をダブルクリックして直接開いても動きません。
- このフォルダで `python -m http.server` などを実行してローカルサーバーを立て、表示されたアドレス（例：http://localhost:8000/）をブラウザで開いてください。
- 対応ブラウザ：Chrome（書き出しに WebCodecs を使用）。Chrome 以外のブラウザは未対応・未確認です。

## 更新するとき（キャッシュ対策）
GitHub Pages はファイルを10分ほどキャッシュするため、更新直後に古いJSが混ざることがあります。
読み込むファイルにバージョン番号（`?v=...`）を付けて防いでいます。ファイルを変更したら、アップロード前に次を実行してください。

```
node tools/stamp-version.mjs 0.5.0    # バージョンを上げるとき（機能追加は真ん中、修正は右の数字を上げる）
node tools/stamp-version.mjs          # バージョンはそのまま、ビルド番号（日時）だけ更新
```

アプリ名の右の表示（v0.0.0）、`index.html` の importmap、`js/version.js` が書き換わります。

## 構成
- `index.html` / `css/style.css`
- `js/state.js` … プロジェクトデータ・生成操作・Undo/Redo
- `js/tree.js` / `js/layers.js` … レイヤー（グループ・マスク含む）の操作と幾何計算
- `js/storage.js` … ブラウザ内の自動保存（IndexedDB）・JSON保存
- `js/ui/` … 生成・編集タブの画面、プレビュー上の直接操作
- `js/gen/` … 生成エンジン（構図・モーション・装飾、パレット、割合、品質チェック）
- `js/anim.js` … アニメーション評価（イージング・繰り返し）
- `js/render.js` … 1フレーム描画（グループ・マスク・ドロップシャドウの合成も含む。プレビューと書き出しで共通）
- `js/export/` … 書き出し（WebM・MP4 は Mediabunny、GIF は gifenc、APNG・PNG連番は自前エンコード＋fflate）
- `tools/stamp-version.mjs` … バージョン番号の付与
- `vendor/` … バージョン固定で同梱（mediabunny 1.46.0 / gifenc 1.0.3 / fflate 0.8.3、各ライセンス同梱）

## ライセンス
Copyright (c) 2026 Ibaran1um All Rights Reserved.
独自の利用規約です。改変しないままの利用（個人・商用とも）は可能ですが、複製・再配布・改変物の公開・販売などは禁止しています。詳しくは [LICENSE](LICENSE) をご覧ください。
