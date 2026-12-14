/* Codex Prism · GPL-3.0-only · Shared with the standalone, offline theme picker.
 * Only pass appearance fields. No host API, clipboard, local files or storage here. */
const nativePalettes = {
  obsidian:  ['dark',  '#0e0e11','#f1f2f5','#76bdea'],
  warm:      ['dark',  '#141413','#f5f0e6','#efb77b'],
  crystal:   ['light', '#f4f7fb','#192237','#2c6ac6'],
  alabaster: ['light', '#f6f4ee','#28211c','#ae5529'],
};
const nativeAccents = {
  cobalt:['#81baff','#215fd0'], iris:['#b398fa','#7543bd'],
  amber:['#f5bc67','#955813'], mono:['#d8dce4','#404755'],
};

function nativeTheme({skin,accent,uiFont,codeFont,tint,host}) {
  const palette=skin==='host' ? host : nativePalettes[skin];
  if (!Array.isArray(palette)) return null;
  const [variant,surface,ink,base]=palette;
  const light=variant==='light';
  const accentColor=nativeAccents[accent]?.[+light] || tint || base;
  if ((!light && variant!=='dark') || ![surface,ink,accentColor].every(v=>/^#[a-f0-9]{6}$/i.test(v))) return null;
  const font=v=>typeof v==='string' && v!=='default' && /^[\p{L}\p{N} ._-]{1,80}$/u.test(v) ? v : null;
  return 'codex-theme-v1:'+JSON.stringify({
    codeThemeId:'codex',
    theme:{
      accent:accentColor, contrast:light?45:60,
      fonts:{code:font(codeFont),ui:font(uiFont)}, ink, opaqueWindows: true,
      semanticColors: light
        ? {diffAdded:'#137143',diffRemoved:'#b53037',skill:'#7144ae'}
        : {diffAdded:'#50c991',diffRemoved:'#f7797c',skill:'#bc9cff'},
      surface,
    },
    variant,
  });
}
