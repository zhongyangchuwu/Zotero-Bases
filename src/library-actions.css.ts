export const libraryActionsCSS = String.raw`
.zb-workspace[data-native] {
  --zb-command-bg: color-mix(in srgb, var(--zb-bg) 78%, var(--zb-surface));
  --zb-command-radius: 0.5em;
  --zb-command-rule: color-mix(in srgb, var(--zb-border) 72%, transparent);
  position: relative;
  padding: 0.48em 0.65em;
  gap: 0.4em;
}
.zb-workspace[data-native] .zb-panel { position: relative; min-width: 0; gap: 0.4em; }
.zb-workspace[data-native] :is(.zb-top, .zb-toolbar) { gap: 0.27em 0.35em; }
.zb-workspace[data-native] .zb-top { border-bottom: 1px solid var(--zb-command-rule); padding-block-end: 0.4em; }
.zb-workspace[data-native] .zb-tabs { flex-wrap: nowrap; flex: 1 1 10em; }
.zb-workspace[data-native] .zb-tabs .zb-tool-icon { flex: none; }
.zb-workspace[data-native] .zb-tablist { min-width: 0; }
.zb-workspace[data-native] .zb-tablist button {
  flex: none;
  max-inline-size: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zb-workspace[data-native] .zb-tablist button:not([aria-selected='true'], :hover) { color: var(--zb-muted); background: transparent; border-color: transparent; }
.zb-workspace[data-native] .zb-toolbar { font-size: 0.95em; }
.zb-workspace[data-native] .zb-scope { min-width: 0; max-width: min(100%, 14em); flex-wrap: nowrap; }
.zb-workspace[data-native] .zb-scope .zb-select-chevron { grid-template-columns: minmax(0, 1fr); max-width: 100%; }
.zb-workspace[data-native] .zb-scope > span:first-child { display: none; }
.zb-workspace[data-native] .zb-scope select { min-width: 0; width: 100%; max-width: 100%; text-overflow: ellipsis; font-weight: 550; }
.zb-workspace[data-native] :is(.zb-toolbar, .zb-top) .zb-tool { padding-inline: 0.5em; }
.zb-workspace[data-native] .zb-top .zb-add-item { color: var(--zb-accent); border-color: var(--zb-command-rule); font-weight: 550; }
.zb-workspace[data-native] .zb-table-status { font-size: 0.9em; }
.zb-workspace .zb-add-pane { min-inline-size: min(24em, 85vw); padding: 0.8em; }
.zb-workspace .zb-add-pane > div { align-items: flex-end; }
.zb-workspace .zb-add-pane label { display: grid; flex: 1; min-width: 0; gap: 0.35em; }
.zb-workspace .zb-add-pane input { min-width: 0; width: 100%; }
.zb-workspace .zb-add-pane hr { width: 100%; border: none; border-top: 1px solid var(--zb-command-rule); }
.zb-workspace .zb-add-pane button[type='submit'] { color: var(--zb-accent); border-color: currentColor; }
.zb-workspace .zb-file-drop {
  position: absolute; inset: 0.65em; z-index: 20; display: grid; place-items: center;
  background: color-mix(in srgb, var(--zb-bg) 70%, transparent);
  border: 2px dashed var(--zb-accent); color: var(--zb-accent); pointer-events: none;
  font-size: 1.3em; font-weight: 600;
}
.zb-workspace .zb-item-menu { gap: 0.08em; min-inline-size: min(18em, 86vw); padding: 0.35em; }
.zb-workspace .zb-item-menu button {
  display: flex; align-items: center; gap: 1.4em; justify-content: space-between;
  padding: 0.25em 0.65em; min-height: 1.9em;
}
.zb-workspace .zb-item-menu button { max-inline-size: min(32em, 80vw); white-space: normal; overflow-wrap: anywhere; text-align: start; }
.zb-workspace .zb-item-menu kbd { color: var(--zb-muted); font: inherit; font-size: 0.88em; }
.zb-workspace .zb-item-menu button:focus-visible { background: var(--zb-selected); outline-offset: -2px; }
.zb-workspace .zb-item-menu hr { margin-block: 0.2em; }
.zb-workspace .zb-erase-confirm { padding: 1em; gap: 1em; width: min(24em, 90vw); }
.zb-workspace .zb-erase-confirm .zb-line { justify-content: end; }
.zb-workspace .zb-collection-menu { gap: 0.1em; }
.zb-workspace .zb-collection-menu input { position: sticky; top: 0; margin-block-end: 0.35em; background: var(--zb-bg); }
.zb-workspace .zb-collection-menu button { max-width: min(36em, 80vw); overflow-wrap: anywhere; }
.zb-workspace .zb-native-bulk {
  gap: 0.35em; padding: 0.33em 0.5em; border-radius: var(--zb-command-radius);
  background: var(--zb-command-bg); font-size: 0.94em; font-variant-numeric: tabular-nums;
  max-inline-size: 100%; max-block-size: 45%; overflow: auto;
}
.zb-workspace .zb-native-bulk.zb-floating {
  position: absolute; bottom: 1.75em; left: 50%; transform: translateX(-50%); z-index: 5;
  box-shadow: var(--zb-floating-shadow); inline-size: max-content; max-inline-size: calc(100% - 1.1em);
}
.zb-workspace .zb-native-bulk strong { padding-inline: 0.25em 0.55em; color: var(--zb-accent); white-space: nowrap; }
.zb-workspace .zb-bulk-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 0.15em; flex: 1; }
.zb-workspace .zb-bulk-tools button { display: inline-flex; align-items: center; gap: 0.35em; background: transparent; border-color: transparent; white-space: nowrap; }
.zb-workspace .zb-bulk-tools button:is([aria-expanded='true'], :hover:not(:disabled)) { background: var(--zb-selected); }
.zb-workspace .zb-bulk-tools svg { width: 1em; height: 1em; }
.zb-workspace .zb-bulk-tools { min-inline-size: 0; }
.zb-workspace .zb-bulk-tools button { max-inline-size: 100%; white-space: normal; overflow-wrap: anywhere; text-align: start; }
.zb-workspace .zb-native-bulk { min-inline-size: 0; }
.zb-workspace .zb-native-bulk fieldset { flex: 0 0 100%; border-block-start: 1px solid var(--zb-command-rule); padding-block-start: 0.35em; }
.zb-workspace .zb-native-bulk [data-bulk-section] { width: 100%; }
.zb-workspace .zb-native-bulk [data-bulk-section]:not([data-expanded]) { display: none; }
.zb-workspace .zb-native-bulk select[name='collection'] { min-width: 8em; max-width: min(100%, 22em); flex: 1; }
.zb-workspace .zb-panel:has(.zb-floating:not([hidden])) .zb-table-wrap { scroll-padding-bottom: 4em; padding-bottom: 3.5em; }
.zb-workspace .zb-panel:has(.zb-floating:not([hidden])) .zb-board { padding-bottom: 3.5em; }
.zb-workspace .zb-board-card:has(.zb-card-select) { position: relative; padding-inline-start: 2em; }
.zb-workspace .zb-card-select { position: absolute; inset-inline-start: 0.43em; top: 0.5em; margin: 0; }
.zb-workspace .zb-board-card[data-selected='true'] { background: var(--zb-selected); border-color: var(--zb-accent); }
.zb-workspace[data-native] [data-item-id][data-current] { box-shadow: inset 3px 0 var(--zb-accent); }
.zb-workspace[data-native] tr[data-current] > td:first-child { box-shadow: inset 3px 0 var(--zb-accent); }
.zb-workspace[data-native] tr[data-dragging] { opacity: 0.58; }
.zb-workspace[data-native] tr[draggable='true'] .zb-item-title { cursor: grab; }
.zb-workspace[data-native] :is([data-column='notesCount'], [data-column='attachmentsCount']):is(td, .zb-board-card-value) { cursor: pointer; }
.zb-workspace[data-native] :is([data-column='notesCount'], [data-column='attachmentsCount']):is(td, .zb-board-card-value):hover { color: var(--zb-accent); text-decoration: underline; }
.zb-workspace[data-native][data-appearance='terminal'] { --zb-command-radius: 0; }
.zb-workspace[data-native][data-appearance='terminal'] :is(.zb-item-menu kbd, .zb-native-bulk strong) { font-family: ui-monospace, monospace; }
.zb-workspace[data-native][data-appearance='modern'] { --zb-command-radius: 0.75em; }
`;
