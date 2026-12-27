export const readingCardsCSS = String.raw`
.zb-workspace .zb-reading-progress {
  --zb-progress-ink: color-mix(in srgb, var(--zb-accent) 44%, var(--zb-text));
  position: absolute;
  block-size: 2px;
  border-radius: 1px;
  background: color-mix(in srgb, var(--zb-progress-ink) 12%, transparent);
}
.zb-workspace .zb-reading-progress[data-started]::before {
  content: '';
  display: block;
  inline-size: min(100%, max(2px, var(--zb-reading-percent)));
  block-size: 100%;
  border-radius: inherit;
  background: var(--zb-progress-ink);
}
.zb-workspace td[data-column='title'] > .zb-reading-progress {
  inset-block-end: 0;
  inset-inline: 0.55rem;
}
.zb-reading .zb-reading-card > .zb-reading-progress {
  inset-block-end: 0;
  inset-inline: 0.75em;
}
.zb-workspace .zb-creator-byline {
  display: flex;
  min-inline-size: 0;
  gap: 0.25em;
  white-space: nowrap;
}
.zb-workspace .zb-creator-first {
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zb-workspace .zb-creator-tail { flex: none; }
.zb-workspace .zb-reading {
  flex: 1;
  min-block-size: 3rem;
  min-inline-size: 0;
  position: relative;
  overflow: auto;
  overflow-anchor: none;
  scrollbar-gutter: stable;
  border: 1px solid var(--zb-border);
  border-radius: 0.35rem;
  background: var(--zb-bg);
}
.zb-reading .zb-reading-track {
  position: relative;
  max-inline-size: 68em;
  margin-inline: auto;
}
.zb-reading[data-layout='gallery'] .zb-reading-track { max-inline-size: 110em; }
.zb-reading .zb-reading-probe {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  inline-size: 1em;
  block-size: 1em;
  visibility: hidden;
  pointer-events: none;
}
.zb-reading .zb-reading-message {
  max-inline-size: 40ch;
  margin: 2em auto;
  padding: .85em;
  text-align: center;
  text-wrap: pretty;
  color: var(--zb-muted);
}
.zb-reading .zb-reading-band {
  position: absolute;
  inset-inline: 0;
  box-sizing: border-box;
  padding: 0.2em 0.75em 0.45em;
}
.zb-reading[data-layout='gallery'] .zb-reading-band-items {
  display: grid;
  grid-template-columns: repeat(var(--zb-reading-columns), minmax(0, 1fr));
  gap: 0.65em;
}
.zb-reading .zb-reading-card {
  position: relative;
  min-inline-size: 0;
  min-block-size: 0;
  border: 1px solid var(--zb-border);
  border-radius: 0.5em;
  background: var(--zb-surface);
}
.zb-reading .zb-reading-card:is(:hover, :focus-within) {
  border-color: color-mix(in srgb, var(--zb-border), var(--zb-accent) 35%);
}
.zb-reading .zb-reading-card[data-selected='true'] { background: var(--zb-selected); }
.zb-reading .zb-reading-card[data-current] {
  box-shadow: inset 2px 0 var(--zb-accent);
  border-color: color-mix(in srgb, var(--zb-border), var(--zb-accent) 55%);
}
.zb-reading .zb-reading-card:focus-visible { outline-offset: 0; }
.zb-reading .zb-reading-card[data-dragging] { opacity: 0.7; }
.zb-reading .zb-reading-select {
  position: absolute;
  inset-block-start: 0.62em;
  inset-inline-end: 0.65em;
  z-index: 1;
  margin: 0;
  inline-size: 1em;
  block-size: 1em;
}
.zb-reading .zb-reading-body { padding: 0.58em 0.75em; min-inline-size: 0; }
.zb-reading .zb-reading-header { padding-inline-end: 1.5em; min-inline-size: 0; }
.zb-reading .zb-reading-title {
  margin: 0;
  font-size: 1.08em;
  line-height: 1.26;
  font-weight: 660;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
}
.zb-reading .zb-reading-about { color: var(--zb-muted); font-size: 0.9em; }
.zb-reading .zb-reading-about:empty { display: none; }
.zb-reading .zb-reading-authors,
.zb-reading .zb-reading-venue,
.zb-reading .zb-reading-group-name,
.zb-reading .zb-reading-cover-kicker,
.zb-reading .zb-reading-cover-venue { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zb-reading .zb-reading-citation {
  display: flex;
  align-items: center;
  gap: 0.5em;
  margin-block-start: 0.08em;
}
.zb-reading .zb-reading-type { flex: 0 1 auto; min-inline-size: 0; }
.zb-reading .zb-reading-type .zb-type-badge { max-inline-size: 100%; white-space: nowrap; }
.zb-reading .zb-reading-summary { margin-block: 0.38em 0.12em; }
.zb-reading .zb-reading-abstract {
  overflow: hidden;
  overflow-wrap: anywhere;
  color: color-mix(in srgb, var(--zb-text) 55%, var(--zb-muted));
  margin: 0;
  white-space: pre-line;
  line-height: 1.38;
  font-size: 0.94em;
}
.zb-reading .zb-reading-abstract:not(.zb-reading-abstract-expanded) {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  max-block-size: 3lh;
}
.zb-reading .zb-reading-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.25em 0.6em;
  margin-block-start: 0.3em;
}
.zb-reading .zb-reading-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  flex: 1 1 auto;
  gap: 0.25em 0.45em;
  min-inline-size: 0;
  font-size: 0.86em;
}
.zb-reading .zb-reading-tags, .zb-reading .zb-reading-field { max-inline-size: 100%; min-inline-size: 0; }
.zb-reading .zb-reading-badges .zb-cell-pills { flex-wrap: nowrap; }
.zb-reading .zb-reading-badges .zb-cell-pill:not(.zb-cell-pill-more) { flex: 0 1 auto; }
.zb-reading .zb-reading-field {
  display: inline-flex;
  align-items: baseline;
  gap: 0.28em;
  border: 1px solid var(--zb-pill-border);
  border-radius: 0.3em;
  padding-inline: 0.32em;
  background: color-mix(in srgb, var(--zb-bg), var(--zb-surface) 60%);
}
.zb-reading .zb-reading-field-name { color: var(--zb-muted); flex: none; max-inline-size: min(12em, 44%); }
.zb-reading .zb-reading-field-name, .zb-reading .zb-reading-field-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-inline-size: 0;
}
.zb-reading .zb-reading-actions, .zb-reading .zb-reading-rating {
  display: flex;
  align-items: center;
  gap: 0.12em;
}
.zb-reading .zb-reading-actions { margin-inline-start: auto; flex-wrap: wrap; }
.zb-reading .zb-reading-action {
  display: inline-grid;
  place-items: center;
  inline-size: 1.65em;
  min-block-size: 1.65em;
  padding: 0;
  background: transparent;
  border-color: transparent;
  line-height: 1;
}
.zb-reading .zb-reading-action:is(:hover, :focus-visible):not(:disabled) {
  color: var(--zb-accent);
  background: var(--zb-selected);
}
.zb-reading .zb-reading-action[data-reading-action='abstract'] {
  display: inline-block;
  inline-size: auto;
  padding-inline: 0.1em;
  min-block-size: 1.55em;
  font-size: 0.88em;
  color: var(--zb-link);
}
.zb-reading .zb-reading-rating .zb-reading-action {
  flex: none;
  inline-size: 1.3em;
  color: var(--zb-muted);
  background: transparent;
  border-color: transparent;
}
.zb-reading .zb-reading-star {
  display: block;
  inline-size: 0.94em;
  block-size: 0.94em;
}
.zb-reading .zb-reading-action[data-filled] .zb-reading-star { fill: currentColor; }
.zb-reading .zb-reading-rating .zb-reading-action[data-filled] {
  color: var(--zb-reading-star, light-dark(#876108, #f2cf6d));
  opacity: 1;
}
.zb-reading .zb-reading-rating .zb-reading-action:is(:hover, :focus-visible):not(:disabled) {
  background: var(--zb-selected);
}
@media (prefers-reduced-motion: no-preference) {
  .zb-reading .zb-reading-actions { transition: opacity 120ms ease-out; }
}
@media (hover: hover) and (pointer: fine) {
  .zb-reading[data-layout='digest'] .zb-reading-card:not(:hover, :focus-within) .zb-reading-actions {
    opacity: 0;
  }
}
.zb-reading[data-layout='gallery'] .zb-reading-body { padding: 0.38em 0.57em 0.32em; }
.zb-reading[data-layout='gallery'] .zb-reading-header { padding-inline-end: 0; }
.zb-reading[data-layout='gallery'] .zb-reading-title {
  min-block-size: 2lh;
  font-size: 1em;
  line-height: 1.22;
}
.zb-reading[data-layout='gallery'] .zb-reading-about {
  display: flex;
  min-block-size: 1lh;
  gap: 0.24em;
  line-height: 1.26;
  white-space: nowrap;
}
.zb-reading[data-layout='gallery'] .zb-reading-year { flex: none; }
.zb-reading[data-layout='gallery'] .zb-reading-authors { min-inline-size: 0; }
.zb-reading[data-layout='gallery'] .zb-reading-footer { margin-block-start: 0.14em; }
.zb-reading[data-layout='gallery'] .zb-reading-actions {
  margin-inline-start: 0;
  color: var(--zb-muted);
  gap: 0.15em;
}
.zb-reading[data-layout='gallery'] .zb-reading-rating { gap: 0.06em; }
.zb-reading .zb-reading-cover {
  --zb-cover-ink: var(--zb-choice-tone, var(--zb-accent));
  --zb-cover-tint: color-mix(in srgb, var(--zb-cover-ink) 12%, var(--zb-surface));
  position: relative;
  block-size: var(--zb-reading-cover-height);
  overflow: hidden;
  border-start-start-radius: calc(0.5em - 1px);
  border-start-end-radius: calc(0.5em - 1px);
  border-block-end: 1px solid var(--zb-border);
  background: var(--zb-cover-tint);
}
.zb-reading .zb-reading-cover-design {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.32em;
  padding: 0.46em 1.7em 0.46em 0.8em;
  border-inline-start: 2px solid color-mix(in srgb, var(--zb-cover-ink) 58%, var(--zb-surface));
  background: linear-gradient(124deg, var(--zb-surface), var(--zb-cover-tint));
}
.zb-reading .zb-reading-cover-kicker {
  font-size: 0.72em;
  letter-spacing: 0.045em;
  align-self: start;
  max-inline-size: 100%;
  padding: .18em .42em;
  border-radius: 0.2em;
  background: var(--zb-cover-tint);
  color: color-mix(in srgb, var(--zb-text) 83%, var(--zb-cover-ink));
}
.zb-reading .zb-reading-cover-title {
  font-family: ui-serif, Georgia, serif;
  font-size: 1.14em;
  line-height: 1.14;
  font-weight: 650;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.zb-reading .zb-reading-cover-venue,
.zb-reading .zb-reading-cover-status {
  font-size: 0.78em;
  color: color-mix(in srgb, var(--zb-text) 63%, var(--zb-muted));
}
.zb-reading .zb-reading-cover-status { align-self: end; white-space: nowrap; }
.zb-reading .zb-reading-thumbnail {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  object-fit: contain;
  background: var(--zb-cover-tint);
  visibility: hidden;
}
.zb-reading .zb-reading-cover[data-ready] .zb-reading-thumbnail { visibility: visible; }
.zb-reading .zb-reading-cover[data-ready] .zb-reading-cover-design { visibility: hidden; }
.zb-reading .zb-reading-group {
  display: flex;
  align-items: center;
  gap: 0.46em;
  inline-size: 100%;
  block-size: 100%;
  min-block-size: 0;
  text-align: start;
  padding: 0 0.66em;
  font-weight: 610;
  background: var(--zb-pill-bg);
}
.zb-reading .zb-reading-chevron { color: var(--zb-accent); }
.zb-reading .zb-reading-group-count, .zb-reading .zb-reading-group-aggregate {
  font-size: 0.86em;
  font-weight: normal;
  color: var(--zb-muted);
}
.zb-reading .zb-reading-group-count { flex: none; font-variant-numeric: tabular-nums; }
.zb-reading .zb-reading-group-aggregate {
  margin-inline-start: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`;
