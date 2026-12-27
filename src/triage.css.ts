export const triageCSS = String.raw`
.zb-workspace .zb-reading-setting {
  padding-block-end: .45em;
  border-block-end: 1px solid var(--zb-border);
}
.zb-workspace[data-triage] .zb-top > :is(.zb-tabs, .zb-library-toggle, .zb-add-item, .zb-search-toggle),
.zb-workspace[data-triage] .zb-panel > :is(.zb-quick, .zb-summary),
.zb-workspace[data-triage] .zb-toolbar:not(:has(.zb-retry:not([hidden]))),
.zb-workspace[data-triage] .zb-toolbar > :not(.zb-retry),
.zb-workspace[data-triage] .zb-reading :is(.zb-reading-select, .zb-reading-actions, [data-reading-action='abstract']) {
  display: none;
}
.zb-workspace[data-triage] .zb-top { flex-wrap: nowrap; }
.zb-workspace .zb-triage-bar, .zb-workspace .zb-triage-actions {
  display: flex;
  align-items: center;
  gap: .4em;
  white-space: nowrap;
  min-inline-size: 0;
  font-variant-numeric: tabular-nums;
  font-size: .95em;
}
.zb-workspace .zb-triage-bar {
  flex: 1 1 auto;
  order: -1;
  overflow-x: auto;
  scrollbar-width: thin;
  padding: 3px;
}
.zb-workspace .zb-triage-bar strong { flex: none; }
.zb-workspace .zb-triage-bar progress {
  flex: 1 1 5em;
  min-inline-size: 2em;
  block-size: 2px;
  border: 0;
  border-radius: 1px;
  overflow: hidden;
  appearance: none;
  background: color-mix(in srgb, var(--zb-accent) 14%, var(--zb-bg));
}
.zb-workspace .zb-triage-bar progress::-moz-progress-bar {
  background: color-mix(in srgb, var(--zb-accent) 44%, var(--zb-text));
}
.zb-workspace .zb-triage-counts {
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zb-workspace :is(.zb-triage-counts, .zb-triage-bar [data-triage='reset'], .zb-triage-complete p, .zb-triage-feedback) {
  color: color-mix(in srgb, var(--zb-text) 66%, var(--zb-muted));
}
.zb-workspace .zb-triage-bar button { flex: none; }
.zb-workspace .zb-triage-bar [data-triage='reset'] { border-color: transparent; }
.zb-workspace .zb-triage-actions {
  flex-wrap: wrap;
  justify-content: center;
  padding: .25em .3em;
  border-radius: .35em;
}
.zb-workspace .zb-triage-actions button { padding: .22em .42em; gap: .35em; }
.zb-workspace .zb-triage-actions button:is(:hover, [aria-pressed='true']):not(:disabled) {
  color: var(--zb-text);
  background: var(--zb-selected);
}
.zb-workspace .zb-triage-actions kbd {
  font: 600 .9em ui-monospace, monospace;
  color: var(--zb-text);
  background: var(--zb-pill-bg);
  border-radius: .25em;
  min-inline-size: 1.35em;
  padding: .12em .28em;
  text-align: center;
}
.zb-workspace .zb-triage-actions [data-triage='keep'] {
  color: color-mix(in srgb, var(--zb-accent) 56%, var(--zb-text));
  font-weight: 600;
}
.zb-workspace .zb-triage-actions [data-triage='trash'] { color: var(--zb-danger); }
.zb-workspace .zb-triage-complete {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: .45em;
  padding: .5em;
}
.zb-workspace .zb-triage-complete h2 { margin: 0; font-size: 1.2em; }
.zb-workspace .zb-triage-complete p { margin: 0; font-variant-numeric: tabular-nums; }
.zb-workspace .zb-triage-complete-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: .45em;
  margin-block-start: .35em;
}
.zb-workspace .zb-triage-complete [data-triage='back'] {
  background: var(--zb-surface);
  font-weight: 600;
}
.zb-workspace :is(.zb-triage-actions, .zb-triage-complete [data-triage='back']):focus,
.zb-workspace[data-triage] .zb-reading-card:focus {
  outline: 2px solid var(--zb-focus-ring, var(--zb-accent));
  outline-offset: 1px;
}
.zb-workspace .zb-triage-actions:focus { outline-offset: -2px; }

.zb-workspace .zb-triage-feedback {
  flex: none;
  padding-inline: .5em;
  font-size: .9em;
  line-height: 1.45;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.zb-workspace .zb-triage-feedback[data-error] { color: var(--zb-danger); }
.zb-workspace[data-triage] .zb-triage-feedback { block-size: 1lh; }
.zb-workspace:not([data-triage]) .zb-panel:has(> .zb-triage-feedback) { position: relative; }
.zb-workspace:not([data-triage]) .zb-triage-feedback {
  position: absolute;
  z-index: 2;
  inset-block-end: 2.4em;
  inset-inline-end: .6em;
  max-inline-size: calc(100% - 1.2em);
}
.zb-workspace:not([data-triage]) .zb-triage-feedback:not(:empty) {
  padding-block: .3em;
  border: 1px solid var(--zb-border);
  border-radius: .35em;
  background: var(--zb-surface);
}
.zb-workspace[data-triage] .zb-reading { border-color: transparent; container-type: size; }
.zb-workspace[data-triage] .zb-reading-track { max-inline-size: 62em; }
.zb-workspace[data-triage] .zb-reading-band { padding-block-start: clamp(.45em, 2vh, 1.25em); }
.zb-workspace[data-triage] .zb-reading-body {
  display: flex;
  flex-direction: column;
  min-block-size: min(30em, calc(100cqb - 2.5em));
  padding: clamp(.85em, 2.4vw, 1.65em);
}
.zb-workspace[data-triage] .zb-reading-footer { margin-block-start: auto; }
.zb-workspace[data-triage] .zb-reading-header { padding-inline-end: 0; }
.zb-workspace[data-triage] .zb-reading-title {
  font-size: 1.34em;
  line-height: 1.27;
  -webkit-line-clamp: 3;
}
.zb-workspace[data-triage] .zb-reading-about { margin-block-start: .45em; }
.zb-workspace[data-triage] .zb-reading-summary { margin-block: .8em; }
.zb-workspace[data-triage] .zb-reading-abstract {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 8;
  max-block-size: min(8lh, max(2lh, calc(100cqb - 15em)));
  color: var(--zb-text);
  font-size: 1em;
  line-height: 1.5;
}
.zb-workspace[data-appearance='terminal'] .zb-triage-bar { font-family: ui-monospace, monospace; }
.zb-workspace[data-appearance='terminal'] :is(.zb-triage-actions kbd, .zb-triage-feedback) {
  border-radius: 0;
}
`;
