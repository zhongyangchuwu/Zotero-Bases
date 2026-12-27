export const inspectorCSS = String.raw`
.zb-inspector {
  min-width: 0;
  background: var(--zb-surface);
  color: var(--zb-text);
  --zb-inspector-pad: 0.75em;
  --zb-inspector-line: color-mix(in srgb, var(--zb-border) 70%, transparent);
}
.zb-inspector .zb-inspector-banner {
  display: flex;
  align-items: flex-start;
  gap: 0.55em;
  padding: 0.7em var(--zb-inspector-pad) 0.48em;
  flex: none;
}
.zb-inspector .zb-inspector-icon {
  margin-top: 0.15em;
  display: inline-flex;
  flex: none;
}
.zb-inspector .zb-inspector-identity { min-width: 0; flex: 1; }
.zb-inspector .zb-inspector-title {
  margin: 0;
  font-size: 1.05em;
  font-weight: 650;
  line-height: 1.35;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
}
.zb-inspector .zb-inspector-subtitle {
  color: var(--zb-muted);
  font-size: 0.85em;
  margin-block-start: 0.14em;
  overflow-wrap: anywhere;
}
.zb-inspector .zb-inspector-badge {
  font-size: 0.75em;
  white-space: nowrap;
  color: var(--zb-muted);
  background: var(--zb-pill-bg);
  padding: 0.1em 0.45em;
  border: 1px solid var(--zb-inspector-line);
  border-radius: var(--zb-badge-radius);
}
.zb-inspector .zb-inspector-tabs {
  display: flex;
  flex: none;
  gap: 0.2em;
  overflow-x: auto;
  padding: 0.2em var(--zb-inspector-pad) 0;
  border-block-end: 1px solid var(--zb-border);
}
.zb-inspector .zb-inspector-tabs .zb-inspector-button {
  font-size: 0.88em;
  min-height: 2.15em;
  padding: 0.2em 0.5em;
  border-radius: var(--zb-badge-radius) var(--zb-badge-radius) 0 0;
  border: 0;
  border-block-end: 2px solid transparent;
  white-space: nowrap;
  color: var(--zb-muted);
  background: transparent;
}
.zb-inspector .zb-inspector-tabs .zb-inspector-button[aria-selected='true'] {
  color: var(--zb-accent);
  border-block-end-color: var(--zb-accent);
  font-weight: 650;
}
.zb-inspector .zb-inspector-tabs .zb-inspector-button:hover:not(:disabled) { background: var(--zb-row-hover); }
.zb-inspector .zb-inspector-tabs .zb-inspector-button:focus-visible { outline-offset: -2px; }
.zb-inspector .zb-inspector-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0.12em var(--zb-inspector-pad) 0.8em;
}
.zb-inspector .zb-inspector-empty {
  color: var(--zb-muted);
  font-size: 0.9em;
  margin: 0.6em auto;
  max-inline-size: 32ch;
  padding: 1.15em 0.75em;
  text-align: center;
}
.zb-inspector .zb-inspector-group {
  margin: 0.65em 0 0.35em;
  min-width: 0;
}
.zb-inspector .zb-inspector-group + .zb-inspector-group { margin-block-start: 0.9em; }
.zb-inspector .zb-inspector-group-bar {
  min-height: 1.85em;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.1em 0.35em;
  border-block-end: 1px solid var(--zb-inspector-line);
  padding-block-end: 0.28em;
}
.zb-inspector .zb-inspector-group-title {
  margin: 0;
  font-size: 0.85em;
  color: var(--zb-text);
  font-weight: 650;
}
.zb-inspector .zb-inspector-muted {
  margin: 0.25em 0;
  font-size: 0.86em;
  color: var(--zb-muted);
  overflow-wrap: anywhere;
}
.zb-inspector .zb-inspector-field {
  display: grid;
  align-items: baseline;
  grid-template-columns: minmax(4.5em, 31%) minmax(0, 1fr);
  gap: 0.2em 0.55em;
  margin-block: 0.18em;
}
.zb-inspector .zb-inspector-field-wide { grid-template-columns: minmax(0, 1fr); margin-block: 0.4em; }
.zb-inspector .zb-inspector-caption { color: var(--zb-muted); font-size: 0.83em; overflow-wrap: anywhere; }
.zb-inspector .zb-inspector-value {
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  padding: 0.15em 0.3em;
}
.zb-inspector .zb-inspector-input {
  display: block;
  width: 100%;
  min-height: 1.9em;
  min-width: 0;
  border: 1px solid var(--zb-inspector-line);
  border-radius: var(--zb-badge-radius);
  padding: 0.18em 0.35em;
  background: var(--zb-table-bg);
  font-size: 0.91em;
}
.zb-inspector .zb-inspector-input[data-field='title'] { font-weight: 600; }
.zb-inspector .zb-inspector-input[data-field='abstractNote'] {
  min-height: 5em;
  line-height: 1.4;
  resize: vertical;
  white-space: pre-wrap;
}
.zb-inspector .zb-inspector-input[data-field='tag'],
.zb-inspector .zb-inspector-input[data-field='collection'] { margin-block-start: 0.2em; }
.zb-inspector .zb-inspector-check { margin: 0.1em; align-self: center; justify-self: start; }
.zb-inspector .zb-inspector-button {
  min-height: 1.85em;
  min-width: 0;
  padding: 0.12em 0.4em;
  border: 1px solid var(--zb-inspector-line);
  border-radius: var(--zb-badge-radius);
  background: transparent;
  color: var(--zb-text);
  font-size: 0.82em;
  overflow-wrap: anywhere;
}
.zb-inspector .zb-inspector-button:hover:not(:disabled) { background: var(--zb-selected); }
.zb-inspector .zb-inspector-inline,
.zb-inspector .zb-inspector-row-actions,
.zb-inspector .zb-inspector-creator-tools {
  display: flex;
  align-items: center;
  gap: 0.28em;
  min-width: 0;
}
.zb-inspector .zb-inspector-row-actions { flex-wrap: wrap; }
.zb-inspector .zb-inspector-inline > .zb-inspector-input,
.zb-inspector .zb-inspector-creator-tools > .zb-inspector-input { flex: 1 1 0; }
.zb-inspector .zb-inspector-link {
  color: var(--zb-link);
  font-size: 0.92em;
  overflow-wrap: anywhere;
}
.zb-inspector .zb-inspector-inline > .zb-inspector-link { flex: none; padding: 0 0.25em; }
.zb-inspector .zb-inspector-creator {
  display: grid;
  gap: 0.28em;
  padding-block: 0.38em;
  border-block-end: 1px solid var(--zb-inspector-line);
}
.zb-inspector .zb-inspector-creator-names {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 0.28em;
}
.zb-inspector .zb-inspector-pills {
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.3em;
  margin: 0.25em 0;
}
.zb-inspector .zb-inspector-pill {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  gap: 0.23em;
  border: 1px solid var(--zb-pill-border);
  border-radius: var(--zb-badge-radius);
  padding: 0.05em 0.36em;
  font-size: 0.88em;
  line-height: 1.5;
  background: var(--zb-pill-bg);
  overflow-wrap: anywhere;
}
.zb-inspector .zb-inspector-pill .zb-inspector-button {
  border: 0;
  min-height: unset;
  padding: 0 0.15em;
  font-size: 1em;
}
.zb-inspector .zb-inspector-pill .zb-inspector-button[data-action='jump-collection'] { color: var(--zb-link); }
.zb-inspector .zb-inspector-pill-dot {
  flex: none;
  width: 0.58em;
  height: 0.58em;
  border-radius: 50%;
}
.zb-inspector .zb-inspector-child {
  padding: 0.48em 0.55em;
  margin-block: 0.45em;
  background: color-mix(in srgb, var(--zb-bg) 48%, var(--zb-surface));
  border: 1px solid var(--zb-inspector-line);
  border-radius: var(--zb-badge-radius);
}
.zb-inspector .zb-inspector-child-title {
  display: flex;
  align-items: baseline;
  gap: 0.33em;
  min-width: 0;
}
.zb-inspector .zb-inspector-child-title .zb-native-icon { align-self: center; flex: none; }
.zb-inspector .zb-inspector-child-title .zb-inspector-button {
  text-align: start;
  font-size: 0.94em;
  font-weight: 620;
  border-color: transparent;
  padding: 0.1em 0.22em;
  line-height: 1.25;
}
.zb-inspector .zb-inspector-child-preview {
  margin: 0.12em 0 0.32em;
  padding-inline-start: 0.2em;
  font-size: 0.84em;
  color: var(--zb-muted);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.zb-inspector .zb-inspector-child .zb-inspector-row-actions { margin-block-start: 0.32em; }
.zb-inspector .zb-inspector-status {
  flex: none;
  padding: 0.35em var(--zb-inspector-pad);
  border-block-start: 1px solid var(--zb-inspector-line);
  color: var(--zb-muted);
  font-size: 0.84em;
}
`;
