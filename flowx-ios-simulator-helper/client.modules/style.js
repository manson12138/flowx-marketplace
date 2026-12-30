export const styles = `
.ios-page {
  flex: 1; min-width: 0; height: 100%; overflow: auto; box-sizing: border-box;
  background: var(--fx-bg); color: var(--fx-ink);
  font: 14px/1.55 var(--fx-sans, system-ui, sans-serif);
  container-type: inline-size;
}
.ios-page *, .ios-page *::before, .ios-page *::after { box-sizing: border-box; }
.ios-wrap { max-width: 1040px; margin: 0 auto; padding: clamp(16px, 4vw, 44px) clamp(14px, 3.5vw, 40px) 0; }
.ios-head h1 { margin: 0 0 6px; font-size: clamp(22px, 3.2vw, 30px); line-height: 1.25; letter-spacing: -.02em; }
.ios-head p { margin: 0; color: var(--fx-muted); max-width: 78ch; }
.ios-notice { margin-top: 16px; padding: 12px 14px; border-radius: 11px; border: 1px solid var(--fx-border); background: var(--fx-card); }
.ios-notice-error { border-color: var(--fx-red-line); background: var(--fx-red-bg); color: var(--fx-red); }
.ios-notice strong { display: block; margin-bottom: 3px; }
.ios-notice small { color: inherit; opacity: .86; }
.ios-card { margin-top: 14px; padding: clamp(14px, 2.4vw, 20px); background: var(--fx-card); border: 1px solid var(--fx-border); border-radius: 14px; }
.ios-card > header { margin-bottom: 14px; }
.ios-card h2 { margin: 0 0 4px; font-size: 16px; line-height: 1.35; }
.ios-card header p { margin: 0; color: var(--fx-muted); font-size: 12.5px; }
.ios-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 22px; }
.ios-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ios-field.ios-wide { grid-column: 1 / -1; }
.ios-field-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.ios-field label { font-weight: 600; font-size: 13px; }
.ios-hint { margin: 0; color: var(--fx-muted); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.ios-field .fx-input, .ios-field .fx-textarea { min-height: 36px; font: inherit; color: var(--fx-ink); width: 100%; }
.ios-field .fx-textarea { min-height: 92px; resize: vertical; font-family: var(--fx-mono, ui-monospace, monospace); line-height: 1.5; }
.ios-field input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--fx-accent); }
.ios-switch { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 36px; padding: 7px 10px; border: 1px solid var(--fx-border); border-radius: 9px; background: var(--fx-input); }
.ios-switch span { flex: 1; min-width: 0; }
.ios-field-error { margin: 0; color: var(--fx-red); font-size: 12px; }
.ios-field [aria-invalid="true"] { border-color: var(--fx-red); }
.ios-tools-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ios-tools-row .fx-btn { min-height: 34px; }
.ios-summary { margin-top: 14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); gap: 8px 18px; font-size: 12.5px; }
.ios-summary div { min-width: 0; overflow-wrap: anywhere; }
.ios-summary dt { color: var(--fx-muted); margin: 0; }
.ios-summary dd { margin: 1px 0 0; }
.ios-checks { list-style: none; margin: 14px 0 0; padding: 0; border-top: 1px solid var(--fx-border); }
.ios-checks li { padding: 10px 0; border-bottom: 1px solid var(--fx-border); }
.ios-check-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
.ios-check-head b { font-size: 13px; }
.ios-badge { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11px; border: 1px solid var(--fx-border); color: var(--fx-muted); background: var(--fx-tint); }
.ios-badge-ok { color: var(--fx-green); border-color: var(--fx-green-line); background: var(--fx-green-bg); }
.ios-badge-fail { color: var(--fx-red); border-color: var(--fx-red-line); background: var(--fx-red-bg); }
.ios-check-detail { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; color: var(--fx-muted); }
.ios-check-fix { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
.ios-actions { position: sticky; bottom: 0; z-index: 1; margin-top: 18px; padding: 12px 0 18px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; background: var(--fx-bg); border-top: 1px solid var(--fx-border); }
.ios-actions .fx-btn { min-height: 36px; }
.ios-action-status { flex: 1; min-width: 170px; font-size: 12.5px; color: var(--fx-muted); }
.ios-action-status[data-kind="error"] { color: var(--fx-red); }
.ios-action-status[data-kind="success"] { color: var(--fx-green); }
.ios-loading { padding: 36px 0; color: var(--fx-muted); }
.ios-empty { margin: 10px 0 0; color: var(--fx-muted); font-size: 12.5px; }
.ios-retry { margin-top: 10px; }
@container (max-width: 640px) {
  .ios-grid { grid-template-columns: 1fr; }
  .ios-field.ios-wide { grid-column: auto; }
}
@media (max-width: 560px) {
  .ios-grid { grid-template-columns: 1fr; }
  .ios-field.ios-wide { grid-column: auto; }
  .ios-actions { align-items: stretch; }
  .ios-action-status { flex-basis: 100%; }
}
`
