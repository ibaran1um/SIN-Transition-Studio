export const PALETTE_PRESETS = [
  { id: 'dark-cinematic', name: 'ダークシネマティック', main: ['ディープブルー', '#192B43'], sub: ['スレートブルー', '#526D88'], accent: ['ペールグレー', '#B8C7D8'] },
  { id: 'earth', name: 'アースカラー', main: ['オリーブ', '#68734D'], sub: ['ブラウン', '#8A6348'], accent: ['ベージュ', '#D6C4A5'] },
  { id: 'gothic-romance', name: 'ゴシックロマンス', main: ['ブラック', '#202027'], sub: ['ワインレッド', '#702C43'], accent: ['アンティークゴールド', '#B69A61'] },
  { id: 'cool-pastel', name: 'クールパステル', main: ['ラベンダー', '#B7A6D9'], sub: ['ミント', '#A9D3C6'], accent: ['ペールブルー', '#A9C9E8'] },
  { id: 'monochrome', name: 'モノクローム', main: ['ブラック', '#202020'], sub: ['グレー', '#777777'], accent: ['ホワイト', '#EEEEEE'] },
  { id: 'neon-future', name: 'ネオンフューチャー', main: ['ディープネイビー', '#151D3B'], sub: ['シアン', '#26D9E8'], accent: ['マゼンタ', '#E83DAD'] },
  { id: 'warm-tone', name: 'ウォームトーン', main: ['テラコッタ', '#B9684B'], sub: ['アンバー', '#D49A50'], accent: ['クリーム', '#F1E2C5'] },
  { id: 'muted', name: 'ミューテッドカラー', main: ['ダスティグリーン', '#89968A'], sub: ['ダスティブルー', '#8196A8'], accent: ['グレージュ', '#B9AEA0'] },
];

export const THEMES = [
  {
    id: 'elegant', label: '上品',
    palettes: ['dark-cinematic', 'earth', 'gothic-romance', 'monochrome', 'muted'],
    density: { simple: 60, standard: 35, decorative: 5 },
  },
  {
    id: 'digital', label: 'デジタル',
    palettes: ['neon-future', 'dark-cinematic', 'monochrome', 'cool-pastel'],
    density: { simple: 20, standard: 60, decorative: 20 },
  },
  {
    id: 'pop', label: 'ポップ',
    palettes: ['cool-pastel', 'warm-tone', 'neon-future'],
    density: { simple: 5, standard: 35, decorative: 60 },
  },
  {
    id: 'random', label: 'すべてランダム',
    palettes: PALETTE_PRESETS.map((p) => p.id),
    density: { simple: 34, standard: 33, decorative: 33 },
  },
];
export const CONCRETE_THEMES = ['elegant', 'digital', 'pop'];

export const DENSITIES = [
  { id: 'none', label: 'なし', decor: [0, 0] },
  { id: 'simple', label: 'シンプル', decor: [3, 5] },
  { id: 'standard', label: '標準', decor: [6, 15] },
  { id: 'decorative', label: '装飾的', decor: [16, 30] },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
export const presetById = (id) => PALETTE_PRESETS.find((p) => p.id === id);

export const DECOR_CHOICES = [
  { id: 'ring', label: 'リング' }, { id: 'dot', label: 'ドット' }, { id: 'line', label: 'ライン' },
  { id: 'frame', label: 'フレーム' }, { id: 'square', label: 'スクエア' }, { id: 'hex', label: '六角形' },
  { id: 'triangle', label: '三角形' }, { id: 'pentagon', label: '五角形' },
  { id: 'cloud', label: '雲' }, { id: 'star5', label: '星（★）' }, { id: 'star4', label: '星（4つ角）' },
  { id: 'drop', label: 'しずく' }, { id: 'wave', label: 'ウェーブ' }, { id: 'snowflake', label: '氷の結晶' }, { id: 'note', label: '音符' },
];
