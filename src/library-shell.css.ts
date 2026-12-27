export const libraryShellCSS = String.raw`
.zb-workspace .zb-shell {
  position: relative;
  isolation: isolate;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.zb-workspace .zb-shell > .zb-panel {
  flex: 1 1 0;
  min-width: 0;
}
.zb-workspace .zb-shell-side {
  --zb-grip-size: 8px;
  --zb-shell-radius: 0.35rem;
  display: flex;
  flex: none;
  flex-direction: row;
  width: min(calc(var(--zb-side-width) + var(--zb-grip-size)), 100%);
  min-height: 0;
  visibility: visible;
}
.zb-workspace .zb-shell-right { flex-direction: row-reverse; }
.zb-workspace .zb-shell-side:not([data-position='overlay'])[data-open='false'] { display: none; }
.zb-workspace .zb-shell-side[data-position='overlay'] {
  position: absolute;
  z-index: 9;
  inset-block: 0;
  opacity: 1;
  transform: none;
  transition: transform 160ms ease-out, opacity 160ms ease-out, visibility 160ms;
}
.zb-workspace .zb-shell-left[data-position='overlay'] { inset-inline-start: 0; }
.zb-workspace .zb-shell-right[data-position='overlay'] { inset-inline-end: 0; }
.zb-workspace .zb-shell-side[data-position='overlay'][data-open='false'] {
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
}
.zb-workspace .zb-shell-left[data-position='overlay'][data-open='false'] { transform: translateX(-0.8rem); }
.zb-workspace .zb-shell-right[data-position='overlay'][data-open='false'] { transform: translateX(0.8rem); }
.zb-workspace .zb-shell-left:dir(rtl)[data-position='overlay'][data-open='false'] { transform: translateX(0.8rem); }
.zb-workspace .zb-shell-right:dir(rtl)[data-position='overlay'][data-open='false'] { transform: translateX(-0.8rem); }
@starting-style {
  .zb-workspace .zb-shell-side[data-position='overlay'][data-open='true'] { opacity: 0; }
  .zb-workspace .zb-shell-left[data-position='overlay'][data-open='true'] { transform: translateX(-0.8rem); }
  .zb-workspace .zb-shell-right[data-position='overlay'][data-open='true'] { transform: translateX(0.8rem); }
  .zb-workspace .zb-shell-left:dir(rtl)[data-position='overlay'][data-open='true'] { transform: translateX(0.8rem); }
  .zb-workspace .zb-shell-right:dir(rtl)[data-position='overlay'][data-open='true'] { transform: translateX(-0.8rem); }
}
@media (prefers-reduced-motion: reduce) {
  .zb-workspace .zb-shell-side[data-position='overlay'] { transition: none; }
}
.zb-workspace[data-appearance='terminal'] .zb-shell-side { --zb-shell-radius: 0; }
.zb-workspace[data-appearance='modern'] .zb-shell-side { --zb-shell-radius: 0.7rem; }
.zb-workspace :is(.zb-library, .zb-inspector) {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--zb-border);
  border-radius: var(--zb-shell-radius);
  background: var(--zb-surface);
  overflow: hidden;
}
.zb-workspace .zb-shell-side[data-position='overlay'] :is(.zb-library, .zb-inspector) {
  box-shadow: var(--zb-floating-shadow);
}
.zb-workspace .zb-shell-grip {
  position: relative;
  flex: 0 0 var(--zb-grip-size);
  cursor: col-resize;
  touch-action: none;
}
.zb-workspace .zb-shell-grip::before {
  content: '';
  position: absolute;
  inset-block: 0.25rem;
  inset-inline: 3px;
  border-radius: 2px;
}
.zb-workspace .zb-shell-grip:is(:hover, :focus-visible)::before,
.zb-workspace .zb-shell[data-resizing] .zb-shell-grip:focus::before {
  background: var(--zb-accent);
}
.zb-workspace .zb-shell-grip:focus-visible { outline-offset: -1px; }
.zb-workspace .zb-shell[data-resizing] {
  cursor: col-resize;
  user-select: none;
}
.zb-workspace :is(.zb-library-toggle, .zb-inspector-toggle) { flex: none; }
.zb-workspace .zb-shell-toggle-icon {
  position: relative;
  width: 0.92em;
  height: 0.77em;
  border: 1.5px solid currentColor;
  border-radius: 2px;
}
.zb-workspace .zb-shell-toggle-icon::before {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  width: 32%;
  border-inline-end: 1.5px solid currentColor;
}
.zb-workspace .zb-inspector-toggle .zb-shell-toggle-icon::before {
  inset-inline: auto 0;
  border-inline: 1.5px solid currentColor;
  border-inline-end: 0;
}
.zb-workspace :is(.zb-library-toggle, .zb-inspector-toggle)[aria-expanded='true'] .zb-shell-toggle-icon::before {
  background: var(--zb-accent);
}
.zb-workspace .zb-tree-heading {
  padding: 0.6em 0.7em 0.2em;
  color: var(--zb-text);
  font-size: 0.9em;
  font-weight: 600;
}
.zb-workspace .zb-tree-path {
  padding: 0 0.8em 0.5em;
  color: var(--zb-muted);
  font-size: 0.78em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zb-workspace .zb-tree-filter {
  margin: 0 0.46em 0.34em;
  min-width: 0;
  background: var(--zb-table-bg);
  font-size: 0.88em;
}
.zb-workspace .zb-library-tree {
  flex: 0 1 auto;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0.24em 0.32em 0.42em;
}
.zb-workspace .zb-tree-empty {
  color: var(--zb-muted);
  padding: 0.45em 0.72em;
  font-size: 0.87em;
}
.zb-workspace .zb-tree-item[aria-selected] {
  color: var(--zb-text);
  background: transparent;
  outline: none;
}
.zb-workspace .zb-tree-node {
  display: flex;
  align-items: center;
  gap: 0.4em;
  padding-inline: 0.22em 0.4em;
  min-height: 1.75em;
  border-radius: min(0.28rem, var(--zb-shell-radius));
  cursor: pointer;
  user-select: none;
  font-size: 0.89em;
}
.zb-workspace .zb-tree-children {
  padding-inline-start: 0.58em;
  margin-inline-start: 0.46em;
  border-inline-start: 1px solid color-mix(in srgb, var(--zb-border) 64%, transparent);
}
.zb-workspace .zb-tree-node:hover { background: var(--zb-row-hover); }
.zb-workspace .zb-tree-item[aria-selected='true'] > .zb-tree-node {
  color: var(--zb-accent);
  background: var(--zb-selected);
  font-weight: 600;
}
.zb-workspace .zb-tree-item:focus-visible > .zb-tree-node {
  outline: 2px solid var(--zb-focus-ring);
  outline-offset: -2px;
}
.zb-workspace .zb-tree-item[data-drop-target] > .zb-tree-node {
  background: var(--zb-selected);
  outline: 2px dashed var(--zb-accent);
  outline-offset: -2px;
}
.zb-workspace .zb-tree-item[data-drop-target='move'] > .zb-tree-node { outline-style: solid; }
.zb-workspace .zb-tree-name {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zb-workspace .zb-tree-count {
  flex: none;
  color: var(--zb-muted);
  font-variant-numeric: tabular-nums;
  font-size: 0.85em;
}
.zb-workspace .zb-tree-arrow {
  flex: 0 0 0.92em;
  height: 1.65em;
  display: grid;
  place-items: center;
  color: var(--zb-muted);
}
.zb-workspace .zb-tree-arrow[data-branch]::before {
  content: '';
  display: block;
  width: 0.34em;
  height: 0.34em;
  border: solid currentColor;
  border-width: 1.4px 1.4px 0 0;
  transform: rotate(45deg);
}
.zb-workspace .zb-tree-arrow[data-branch]:dir(rtl)::before { transform: rotate(-135deg); }
.zb-workspace .zb-tree-item[aria-expanded='true'] > .zb-tree-node .zb-tree-arrow::before {
  transform: translateY(-0.1em) rotate(135deg);
}
.zb-workspace .zb-tree-icon {
  box-sizing: border-box;
  flex: 0 0 0.76em;
  height: 0.73em;
  color: var(--zb-muted);
  border: 1.3px solid currentColor;
  border-radius: 2px;
  position: relative;
}
.zb-workspace .zb-tree-item[aria-selected='true'] > .zb-tree-node .zb-tree-icon { color: inherit; }
.zb-workspace .zb-tree-item[data-kind='collection'] > .zb-tree-node .zb-tree-icon::before {
  content: '';
  position: absolute;
  inset-block-start: -0.22em;
  inset-inline-start: -1px;
  width: 0.4em;
  height: 0.16em;
  background: currentColor;
  border-radius: 2px 2px 0 0;
}
.zb-workspace .zb-tree-item[data-kind='all'] > .zb-tree-node .zb-tree-icon {
  border-width: 1.3px 0;
  border-radius: 0;
  background: linear-gradient(currentColor, currentColor) center / 100% 1px no-repeat;
}
.zb-workspace .zb-tree-item[data-kind='library'] > .zb-tree-node .zb-tree-icon {
  border-block-width: 2px;
  background: linear-gradient(currentColor, currentColor) center / 1px 100% no-repeat;
}
.zb-workspace .zb-tree-item[data-kind='unfiled'] > .zb-tree-node .zb-tree-icon { border-style: dashed; }
.zb-workspace .zb-tree-item[data-kind='trash'] > .zb-tree-node .zb-tree-icon {
  flex-basis: 0.63em;
  margin-inline: 0.065em;
  border-block-start: 0;
  border-radius: 0 0 2px 2px;
}
.zb-workspace .zb-tree-item[data-kind='trash'] > .zb-tree-node .zb-tree-icon::before {
  content: '';
  position: absolute;
  inset-inline: -0.15em;
  inset-block-start: -0.12em;
  border-block-start: 1.3px solid currentColor;
}
.zb-workspace .zb-collection-menu > button {
  text-align: start;
  border-color: transparent;
  background: transparent;
}
.zb-workspace .zb-collection-menu > button:hover { background: var(--zb-selected); }
.zb-workspace .zb-collection-editor, .zb-workspace .zb-collection-field {
  display: grid;
  gap: 0.45em;
  min-width: 0;
}
.zb-workspace .zb-collection-confirm { max-width: 22em; overflow-wrap: anywhere; }
.zb-workspace .zb-collection-editor-actions { display: flex; flex-wrap: wrap; justify-content: end; gap: 0.3em; }
`;
