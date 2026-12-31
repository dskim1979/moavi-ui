import { styled } from '@mui/material/styles'

export const OverviewStyle = styled('div')`
  & {
    --blue: #1664e5;
    --red: #d82844;
    --amber: #a85000;
    --green: #008056;
    --teal: #007e76;
    --purple: #7540df;
    --indigo: #465de0;
    --paper: var(--mui-palette-background-paper, #fff);
    --line: var(--mui-palette-divider, #dfe7f4);
    --ink: var(--mui-palette-text-primary, #152844);
    --muted: var(--mui-palette-text-secondary, #516886);
    --wash: color-mix(in srgb, var(--blue) 5%, var(--paper));
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    min-width: 0;
    padding-bottom: 20px;
    flex-shrink: 0;
    font-family: 'Pretendard Variable', Pretendard, sans-serif;
    font-size: 13px;
    container-type: inline-size;
  }
  &[data-mode='dark'] {
    --blue: #79b2ff;
    --red: #ff8094;
    --amber: #ffc276;
    --green: #50d8a8;
    --teal: #4dd8cd;
    --purple: #bca0ff;
    --indigo: #99a7ff;
    color-scheme: dark;
  }
  & [data-tone='red'] {
    --tone: var(--red);
  }
  & [data-tone='blue'] {
    --tone: var(--blue);
  }
  & [data-tone='amber'] {
    --tone: var(--amber);
  }
  & [data-tone='purple'] {
    --tone: var(--purple);
  }
  & [data-tone='teal'] {
    --tone: var(--teal);
  }
  & [data-tone='green'] {
    --tone: var(--green);
  }
  & [data-tone='indigo'] {
    --tone: var(--indigo);
  }
  .ops-header,
  .ops-actions,
  .ops-heading,
  .ops-filters,
  .ops-summary strong,
  .ops-review button,
  .ops-review button > span:last-child,
  .ops-search,
  .ops-actions small {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .ops-icon > i {
    font-size: 18px;
  }
  .ops-bars i {
    font-size: 15px;
    color: var(--muted);
  }
  .ops-heading button + button {
    margin-left: 4px;
  }
  .ops-actions .MuiButton-root,
  .ops-filters .MuiButton-root {
    border-radius: 8px;
  }
  .ops-header {
    min-height: 40px;
    flex-wrap: wrap;
  }
  .ops-header h1 {
    font-size: 25px;
    margin: 0 6px 0 0;
    font-weight: 750;
    letter-spacing: -0.04em;
  }
  & small {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.45;
  }
  .ops-actions {
    margin-left: auto;
    flex-wrap: wrap;
  }
  .ops-actions .MuiButton-root,
  .ops-filters .MuiButton-root {
    height: 36px;
    white-space: nowrap;
    font-size: 13px;
    padding-inline: 14px;
  }
  .ops-actions .MuiIconButton-root,
  .ops-filters .MuiIconButton-root {
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--paper);
    color: var(--blue);
    width: 37px;
    height: 36px;
  }
  .ops-actions i,
  .ops-filters i,
  .ops-heading > i {
    font-size: 17px;
    flex-shrink: 0;
  }
  .ops-actions small i {
    font-size: 14px;
  }
  .ops-card,
  .ops-summary {
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--paper);
    min-width: 0;
    box-shadow: 0 2px 5px #21356304;
    scroll-margin-top: 78px;
  }
  .ops-card {
    overflow: clip;
    flex-shrink: 0;
  }
  .ops-summary {
    display: flex;
    background: linear-gradient(
      112deg,
      var(--wash),
      var(--paper) 30%,
      var(--paper) 65%,
      color-mix(in srgb, var(--purple) 5%, var(--paper))
    );
  }
  .ops-summary button,
  .ops-review button,
  .ops-bars button,
  .ops-heading button,
  .ops-segments button {
    font: inherit;
    color: inherit;
    cursor: pointer;
    text-align: left;
    background: none;
    border: none;
  }
  .ops-summary button {
    position: relative;
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    padding: 12px 18px;
    min-height: 125px;
    min-width: 0;
    border-radius: 12px;
  }
  .ops-summary button:first-of-type {
    flex: 1.25;
  }
  .ops-summary button + button:before {
    content: '';
    position: absolute;
    left: 0;
    top: 18px;
    bottom: 18px;
    border-left: 1px solid var(--line);
  }
  .ops-summary strong,
  .ops-summary button > small,
  .ops-review strong,
  .ops-review small,
  .ops-search input {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .ops-summary button > small i,
  .ops-review span:last-child i {
    font-size: 13px;
    vertical-align: middle;
  }
  .ops-summary .ops-icon,
  .ops-review button > .ops-icon {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--tone) 10%, transparent);
    color: var(--tone);
    font-size: 18px;
    flex-shrink: 0;
  }
  .ops-summary b {
    color: var(--tone);
    font-size: 30px;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }
  .ops-summary b small {
    font-size: 15px;
    margin-left: 4px;
  }
  .ops-summary button:hover,
  .ops-summary button[aria-pressed='true'],
  .ops-review button:hover,
  .ops-bars button:hover,
  .ops-bars button[aria-pressed='true'] {
    background: var(--wash);
  }
  .ops-ring {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    position: absolute;
    right: 18px;
    top: 48px;
    mask: radial-gradient(transparent 44%, black 47%);
  }
  .ops-highlights {
    display: grid;
    grid-template-columns: minmax(0, 45fr) minmax(0, 55fr);
    gap: 16px;
  }
  .ops-heading {
    padding: 0 18px;
    min-height: 50px;
    border-bottom: 1px solid var(--line);
    flex-wrap: wrap;
  }
  .ops-heading h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.025em;
  }
  .ops-heading > i,
  .ops-heading button {
    color: var(--blue);
  }
  .ops-heading small,
  .ops-heading button {
    margin-left: auto;
  }
  .ops-badge {
    color: var(--tone);
    background: color-mix(in srgb, var(--tone) 10%, transparent);
    border-radius: 6px;
    padding: 3px 9px;
    font-size: 12px;
    font-weight: 650;
  }
  .ops-review {
    padding: 0 18px;
    min-height: 196px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .ops-review button {
    gap: 12px;
    padding: 0;
    min-height: 65px;
    width: 100%;
  }
  .ops-review button + button {
    border-top: 1px solid var(--line);
  }
  .ops-review button > span {
    min-width: 0;
  }
  .ops-review button > span:last-child {
    margin-left: auto;
    white-space: nowrap;
    flex-shrink: 0;
    color: var(--blue);
    font-size: 12px;
    gap: 3px;
    font-weight: 600;
  }
  .ops-review strong,
  .ops-review small {
    display: block;
  }
  .ops-review strong {
    font-size: 14px;
    margin-bottom: 3px;
  }
  .ops-filters {
    padding: 13px 18px;
  }
  .ops-filters select,
  .ops-search {
    height: 36px;
    border: 1px solid color-mix(in srgb, var(--muted) 38%, transparent);
    border-radius: 7px;
    padding: 0 10px;
    font: inherit;
    color: inherit;
    background: var(--paper);
    min-width: 0;
  }
  .ops-filters select {
    flex: 0 1 145px;
    cursor: pointer;
  }
  .ops-search {
    flex: 1 1 50%;
    color: var(--muted);
  }
  .ops-search:focus-within {
    outline: 2px solid var(--blue);
  }
  .ops-search input {
    border: none;
    outline: none;
    background: none;
    flex: 1;
    color: var(--ink);
    font: inherit;
  }
  .ops-search input::placeholder {
    color: var(--muted);
  }
  .ops-bars {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 24px;
    padding: 10px 18px;
  }
  .ops-bars button {
    display: grid;
    grid-template-columns: 16px minmax(95px, auto) minmax(30px, 1fr) 20px;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    padding: 0;
    font-size: 12px;
    font-weight: 600;
  }
  .ops-bars b {
    text-align: right;
  }
  .ops-bars span {
    border-radius: 8px;
    height: 10px;
    background: var(--wash);
  }
  .ops-bars em {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(100deg, color-mix(in srgb, var(--tone) 60%, var(--paper)), var(--tone));
  }
  .ops-segments {
    margin-left: auto;
    background: var(--wash);
    border-radius: 8px;
    padding: 3px;
  }
  .ops-segments button {
    font-size: 12px;
    padding: 5px 10px;
    color: var(--muted);
  }
  .ops-segments button[aria-pressed='true'] {
    background: var(--paper);
    color: var(--blue);
    border-radius: 6px;
    box-shadow: 0 1px 4px #17244c19;
  }
  .ops-card .MuiDataGrid-columnHeader:not(:hover):not(:focus-within) .MuiDataGrid-menuIcon,
  .ops-card .MuiDataGrid-columnHeader:not(:hover):not(:focus-within) .MuiDataGrid-columnSeparator {
    opacity: 0;
  }
  .ops-card .MuiDataGrid-cell .MuiChip-root {
    border: 0;
    font-weight: 600;
    color: var(--chip, var(--ink));
    background: color-mix(in srgb, var(--chip, var(--muted)) 11%, transparent);
  }
  /* 테두리를 없앤 아이콘 칩: MUI 가 테두리 기준으로 준 음수 여백 때문에 아이콘이 글자를 덮던 것 */
  .ops-card .MuiDataGrid-cell .MuiChip-root .MuiChip-icon {
    margin: 0 0 0 7px;
  }
  .ops-card .MuiDataGrid-cell .MuiChip-root:has(.MuiChip-icon) .MuiChip-label {
    padding-left: 5px;
  }
  .MuiDataGrid-cell .MuiChip-colorError {
    --chip: var(--red);
  }
  .MuiDataGrid-cell .MuiChip-colorInfo,
  .MuiDataGrid-cell .MuiChip-colorPrimary {
    --chip: var(--blue);
  }
  .MuiDataGrid-cell .MuiChip-colorSuccess {
    --chip: var(--green);
  }
  .MuiDataGrid-cell .MuiChip-colorWarning {
    --chip: var(--amber);
  }
  .ops-card .MuiDataGrid-cell[data-field='category'] .MuiChip-root,
  .ops-card .MuiDataGrid-cell[data-field='type'] .MuiChip-root {
    background: transparent;
  }
  .ops-card .MuiDataGrid-cell[data-field='category'] .MuiChip-icon {
    display: none;
  }
  .MuiDataGrid-cell .MuiLinearProgress-bar {
    background: linear-gradient(90deg, #81b1ff, #1766e6);
  }
  .ops-card .MuiDataGrid-cell[data-field='type'] .MuiChip-icon {
    font-size: 15px;
  }
  .ops-card .MuiDataGrid-cell[data-field='type'] .MuiChip-label {
    padding-left: 4px;
  }
  .ops-card .MuiDataGrid-cell[data-field='typeLabel'] p {
    font-weight: 650;
  }
  .ops-card .MuiDataGrid-cell[data-field='ts'],
  .ops-card .MuiDataGrid-cell[data-field='name'] {
    padding-left: 16px;
  }
  .ops-card .MuiDataGrid-virtualScroller:not(.MuiDataGrid-virtualScroller--hasScrollX) {
    overflow: clip;
  }
  @container (max-width:1040px) {
    .ops-summary button {
      padding-inline: 10px;
    }
    .ops-ring {
      display: none;
    }
    .ops-heading {
      padding: 6px 10px;
    }
    .ops-filters {
      padding-inline: 10px;
      gap: 6px;
    }
    .ops-bars {
      gap: 4px 12px;
      padding-inline: 10px;
    }
  }
  @container (max-width:960px) {
    .MuiDataGrid-root .MuiDataGrid-topContainer { position: static; }
    .MuiDataGrid-root .MuiDataGrid-virtualScroller {
      overflow: clip;
    }
    .MuiDataGrid-root .MuiDataGrid-scrollbar--horizontal {
      display: none;
    }
    .MuiDataGrid-root .MuiDataGrid-columnHeaders,
    .MuiDataGrid-root .MuiDataGrid-topContainer,
    .MuiDataGrid-root .MuiDataGrid-virtualScrollerContent,
    .MuiDataGrid-root .MuiDataGrid-virtualScrollerRenderZone {
      width: 100% !important;
      position: relative;
      min-height: 0 !important;
      height: auto !important;
    }
    .MuiDataGrid-root .MuiDataGrid-row,
    .MuiDataGrid-root .MuiDataGrid-columnHeaders > [role='row'] {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(158px, 45%), 1fr));
      align-items: center;
      width: 100% !important;
      height: auto !important;
      max-height: none !important;
    }
    .MuiDataGrid-root .MuiDataGrid-columnHeader,
    .MuiDataGrid-root .MuiDataGrid-cell {
      min-width: 0 !important;
      max-width: 100% !important;
      width: auto !important;
    }
    .MuiDataGrid-root .MuiDataGrid-cell {
      padding: 4px 10px;
      min-height: 38px;
      height: auto;
      flex-wrap: wrap;
      gap: 2px;
      border: 0;
    }
    .MuiDataGrid-root .MuiDataGrid-row {
      padding-block: 6px;
      border-bottom: 1px solid var(--line);
    }
    .MuiDataGrid-root .MuiDataGrid-cell::before {
      content: var(--field-title);
      color: var(--muted);
      width: 100%;
      font-size: 11px;
    }
    .MuiDataGrid-root .MuiDataGrid-row > [role="none"],
    .MuiDataGrid-root .MuiDataGrid-columnHeaders > [role="row"] > :not([data-field]),
    .MuiDataGrid-root .MuiDataGrid-cellEmpty,
    .MuiDataGrid-root .MuiDataGrid-scrollbarFiller,
    .MuiDataGrid-root .MuiDataGrid-columnHeader[data-field='stop'],
    .MuiDataGrid-root .MuiDataGrid-columnHeader[data-field='details'],
    .MuiDataGrid-root .MuiDataGrid-filler {
      display: none;
    }
  }
  @container (max-width:860px) {
    .ops-highlights {
      grid-template-columns: minmax(0, 1fr);
    }
    .ops-summary,
    .ops-filters {
      flex-wrap: wrap;
    }
    .ops-summary button,
    .ops-summary button:first-of-type {
      flex: 1 0 30%;
    }
    .ops-filters select,
    .ops-search {
      flex: 1 1 135px;
    }
    .ops-actions small,
    .ops-heading small {
      display: none;
    }
  }
  @container (max-width:480px) {
    .ops-summary button,
    .ops-summary button:first-of-type {
      flex-basis: 48%;
    }
    .ops-bars {
      grid-template-columns: minmax(0, 1fr);
    }
    .ops-actions {
      margin: 0;
    }
    .ops-review {
      padding-inline: 8px;
    }
    .ops-review button > .ops-icon {
      display: none;
    }
  }
`
