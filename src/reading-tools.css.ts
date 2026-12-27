export const readingToolsCSS = String.raw`
.zb-workspace .zb-card-sizes, .zb-workspace .zb-quick, .zb-workspace .zb-quick-chips,
.zb-workspace .zb-quick-pin, .zb-workspace .zb-summary {
  display: flex;
  align-items: center;
  min-width: 0;
}
.zb-workspace .zb-card-sizes button { min-width: 2.15em; justify-content: center; }
.zb-workspace .zb-card-sizes button[aria-pressed='true'],
.zb-workspace .zb-tool[data-action='abstracts'][aria-pressed='true'] {
  color: var(--zb-accent); background: var(--zb-selected); border-color: var(--zb-accent);
}
.zb-workspace .zb-quick, .zb-workspace .zb-quick-chips {
  gap: 0.3em 0.35em;
  white-space: nowrap;
}
.zb-workspace .zb-quick {
  color: var(--zb-muted);
  flex: none;
  align-items: flex-start;
  font-size: .94em;
}
.zb-workspace .zb-quick-chips {
  flex-wrap: wrap;
  padding-inline: 2px;
}
.zb-workspace .zb-quick-pins { display: contents; }
.zb-workspace .zb-quick > button { flex: none; }
.zb-workspace .zb-quick button { min-height: 1.8em; padding: 0.1em 0.46em; background: transparent; }
.zb-workspace .zb-quick .zb-quick-chip { border-radius: 1em; }
.zb-workspace .zb-quick button:is(:hover:not(:disabled),[aria-pressed='true']) { color:var(--zb-accent); background: var(--zb-selected); }
.zb-workspace .zb-quick .zb-quick-toggle { border-color: transparent; padding-inline:.12em .35em; }
.zb-workspace[data-compact-search] .zb-quick-chips { column-gap: .25em; }
.zb-workspace[data-compact-search] .zb-quick-chips > button { padding-inline: .31em; }
.zb-workspace .zb-quick-pin { max-inline-size: 100%; }
.zb-workspace .zb-quick-pin button:first-child { min-width: 0; max-width: 20em; text-overflow: ellipsis; overflow: hidden; border-start-end-radius: 0; border-end-end-radius: 0; }
.zb-workspace .zb-quick-pin button:last-child { flex: none; padding-inline: .4em; border-inline-start: 0; border-start-start-radius: 0; border-end-start-radius: 0; }
.zb-workspace .zb-quick [data-quick='clear'] { color:var(--zb-link); border-color:transparent; }
.zb-workspace .zb-pin-picker { width:24em; }
.zb-workspace .zb-pin-picker .zb-pane-list { overflow-y:auto; max-height:25em; overflow-wrap:anywhere; }
.zb-workspace .zb-filter-group {
  padding:.6em;
  background:color-mix(in srgb,var(--zb-selected) 40%,transparent);
  border-inline-start:2px solid var(--zb-accent);
}
.zb-workspace .zb-filter-logic { justify-content:space-between; }
.zb-workspace .zb-filter-rule > :is(input,.zb-select-chevron) { min-width: 6em; max-width:min(16em,100%); flex:1 1 auto; }
.zb-workspace .zb-filter-rule select { min-width:0; }
.zb-workspace .zb-filter-pin { color:var(--zb-link); }
.zb-workspace .zb-summary {
  flex:none;
  gap:.25em .9em;
  flex-wrap: wrap;
  color:var(--zb-muted);
  font-variant-numeric:tabular-nums;
}
.zb-workspace .zb-summary .zb-review-export { margin-inline-start:auto; color:var(--zb-text); }
.zb-workspace .zb-summary :is(button,select) { font-size:.9em; padding-block:.08em; }
.zb-workspace .zb-summary select { max-width:min(15em,50%); }
.zb-workspace .zb-group-metrics, .zb-workspace .zb-metrics { font-size:.9em; color:var(--zb-muted); }
.zb-workspace .zb-group-metrics { margin-inline-start:1em; }
.zb-workspace > .zb-review-menu {
  width: min(54em, var(--zb-popover-max-width)); padding: .85em;
  grid-template-columns: minmax(0,1fr); gap: .55em;
}
.zb-workspace .zb-review-menu :is(.zb-review-top, .zb-review-presets, .zb-review-options, .zb-review-actions, .zb-review-info) {
  display: flex; align-items: center; flex-wrap: wrap; gap: .45em .6em; min-width: 0;
}
.zb-workspace .zb-review-title { font: inherit; font-size: 1.12em; font-weight: 650; margin: 0 auto 0 0; }
.zb-workspace .zb-review-presets > :is(.zb-select-chevron, input) { min-width: 7em; flex: 1 1 8em; }
.zb-workspace .zb-review-presets select { min-width: 0; }
.zb-workspace .zb-review-body {
  display: grid; grid-template-columns: minmax(12em, 31%) minmax(0, 1fr);
  gap: .8em; height: clamp(15em, 36vh, 23em);
}
.zb-workspace .zb-review-columns, .zb-workspace .zb-review-preview {
  margin: 0; min-height: 0; min-width: 0; overflow: auto; overscroll-behavior: contain;
  border: 1px solid var(--zb-border); border-radius: var(--zb-badge-radius);
}
.zb-workspace .zb-review-columns { padding: .3em; }
.zb-workspace .zb-review-column, .zb-workspace .zb-review-menu label {
  display: flex; min-width: 0; align-items: center; gap: .28em;
}
.zb-workspace .zb-review-column { min-height: 2.2em; padding: .12em .2em; }
.zb-workspace .zb-review-column:hover { background: var(--zb-row-hover); }
.zb-workspace .zb-review-column label { flex: 1; cursor: pointer; overflow-wrap: anywhere; }
.zb-workspace .zb-review-column input { flex: none; }
.zb-workspace .zb-review-column button { padding: 0 .35em; min-width: 1.8em; min-height: 1.8em; }
.zb-workspace .zb-review-output { display: grid; grid-template-rows: auto auto minmax(0, 1fr); min-width: 0; min-height: 0; gap: .5em; }
.zb-workspace .zb-review-options { min-height: 2.1em; }
.zb-workspace .zb-review-options [data-export='placeholder'] { width: 4.3em; }
.zb-workspace .zb-review-preview {
  background: var(--zb-bg); padding: .65em; font: .94em/1.55 ui-monospace, monospace;
  white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; tab-size: 2;
}
.zb-workspace .zb-review-summary { font-variant-numeric: tabular-nums; }
.zb-workspace .zb-review-hint { color: var(--zb-muted); }
.zb-workspace .zb-review-feedback { min-height: 1.5em; color: var(--zb-link); }
.zb-workspace .zb-review-actions { border-top: 1px solid var(--zb-border); padding-top: .6em; }
.zb-workspace .zb-review-actions [data-export='note'] { margin-inline-end: auto; color: var(--zb-link); }
.zb-workspace .zb-review-actions [data-export^='copy-'] {
  color: var(--zb-link); border-color: var(--zb-link); background: var(--zb-selected); font-weight: 600;
}
@media (max-width: 600px) {
  .zb-workspace .zb-review-body { grid-template-columns: minmax(0,1fr); height: auto; }
  .zb-workspace .zb-review-columns { height: 10em; }
  .zb-workspace .zb-review-preview { height: 12em; }
}
.zb-workspace .zb-command-trigger { font-size:.92em; font-variant-numeric:tabular-nums; color:var(--zb-muted); }
.zb-workspace > .zb-commands {
  width: min(43em,94vw);
  left: 50%; transform:translateX(-50%);
  gap:0; padding:0;
  max-height:min(73vh,var(--zb-popover-max-height));
  grid-template-rows:auto minmax(0,1fr) auto;
  border-radius:.8em;
}
.zb-workspace .zb-command-heading, .zb-workspace .zb-command-choice {
  display:flex; align-items:center; gap:.8em;
}
.zb-workspace .zb-command-heading { border-bottom:1px solid var(--zb-border); padding:.65em .95em; }
.zb-workspace .zb-command-input {
  width:100%; min-width:0; border:0; outline:none; font-size:1.18em;
  background:transparent; padding-inline:0;
}
.zb-workspace .zb-command-heading kbd { border:1px solid var(--zb-border); border-radius:.32em; padding:0 .42em; font-size:.86em; color:var(--zb-muted); }
.zb-workspace .zb-command-list { max-height:49vh; overflow:auto; padding:.45em; }
.zb-workspace .zb-command-choice { width:100%; padding:.58em .8em; justify-content:space-between; text-align:start; border-color:transparent; }
.zb-workspace .zb-command-choice[aria-selected='true'] { background:var(--zb-selected); color:var(--zb-link); }
.zb-workspace .zb-command-label { text-overflow:ellipsis; overflow:hidden; white-space:nowrap; }
.zb-workspace .zb-command-choice small { color:var(--zb-muted); flex:none; }
.zb-workspace .zb-command-hint { border-top:1px solid var(--zb-border); color:var(--zb-muted); padding:.68em 1.25em; font-size:.9em; }
.zb-workspace[data-appearance='terminal'] :is(.zb-commands,.zb-quick .zb-quick-chip,.zb-command-heading kbd) { border-radius:0; }
.zb-workspace[data-appearance='terminal'] :is(.zb-quick-toggle, .zb-summary,.zb-group-metrics,.zb-commands) { font-family:ui-monospace, monospace; }
.zb-workspace .zb-panel:has(.zb-floating:not([hidden])) .zb-reading { scroll-padding-bottom:4em; padding-bottom:3.5em; }
`;
