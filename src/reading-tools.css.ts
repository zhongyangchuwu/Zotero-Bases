export const readingToolsCSS = String.raw`
.zb-workspace .zb-card-sizes, .zb-workspace .zb-quick, .zb-workspace .zb-quick-chips,
.zb-workspace .zb-quick-pins, .zb-workspace .zb-quick-pin, .zb-workspace .zb-summary {
  display: flex;
  align-items: center;
  min-width: 0;
}
.zb-workspace .zb-card-sizes button { min-width: 2.15em; justify-content: center; }
.zb-workspace .zb-card-sizes button[aria-pressed='true'],
.zb-workspace .zb-tool[data-action='abstracts'][aria-pressed='true'] {
  color: var(--zb-accent); background: var(--zb-selected); border-color: var(--zb-accent);
}
.zb-workspace .zb-quick, .zb-workspace .zb-quick-chips, .zb-workspace .zb-quick-pins {
  gap: .42em;
  white-space: nowrap;
}
.zb-workspace .zb-quick {
  color: var(--zb-muted);
  flex: none;
  font-size: .94em;
}
.zb-workspace .zb-quick-chips {
  padding: 2px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.zb-workspace .zb-quick-chips > *, .zb-workspace .zb-quick > button, .zb-workspace .zb-quick-pin { flex: none; }
.zb-workspace .zb-quick-pins:empty { display:none; }
.zb-workspace .zb-quick button { min-height: 1.8em; padding: .16em .68em; background: transparent; }
.zb-workspace .zb-quick .zb-quick-chip { border-radius: 1em; }
.zb-workspace .zb-quick button:is(:hover:not(:disabled),[aria-pressed='true']) { color:var(--zb-accent); background: var(--zb-selected); }
.zb-workspace .zb-quick .zb-quick-toggle { border-color: transparent; padding-inline:.12em .35em; }
.zb-workspace .zb-quick-pin button:first-child { max-width: 20em; text-overflow:ellipsis; overflow:hidden; border-start-end-radius:0; border-end-end-radius:0; }
.zb-workspace .zb-quick-pin button:last-child { padding-inline:.42em; border-inline-start:0; border-start-start-radius:0; border-end-start-radius:0; }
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
.zb-workspace .zb-review-menu { gap:.55em; padding:.75em; min-width:min(20em,var(--zb-popover-max-width)); }
.zb-workspace .zb-review-format { display:grid; align-items:center; grid-template-columns:1fr 5.5em 5.5em; gap:.5em; }
.zb-workspace .zb-review-menu [data-export='note'] { margin-block-start:.35em; color:var(--zb-link); }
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
.zb-workspace[data-appearance='terminal'] :is(.zb-quick,.zb-summary,.zb-group-metrics,.zb-commands) { font-family:ui-monospace, monospace; }
.zb-workspace .zb-panel:has(.zb-floating:not([hidden])) .zb-reading { scroll-padding-bottom:4em; padding-bottom:3.5em; }
`;
