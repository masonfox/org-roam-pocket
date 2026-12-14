import { ListRow, RowList } from '../../components/ListRow';

const TEMPLATES = [
  { key: 'note', title: 'Note', type: 'note', detail: 'permanent/ · title and created date' },
  {
    key: 'lit',
    title: 'Literature',
    type: 'literature',
    detail: 'literature/ · with a source line',
  },
  {
    key: 'moc',
    title: 'Map of content',
    type: 'moc',
    detail: 'maps/ · adds (MOC) and a Notes heading',
  },
  { key: 'person', title: 'Person', type: 'person', detail: 'people/ · created date only' },
] as const;

/** New (placeholder until batch 8 builds creation): the four templates, not yet active. */
export function NewScreen() {
  return (
    <>
      <p className="type-ui m-0 text-muted">
        Pick a template. Creating notes arrives in a later build.
      </p>
      <RowList label="Templates">
        {TEMPLATES.map((t) => (
          <ListRow
            key={t.key}
            title={t.title}
            type={t.type}
            detail={t.detail}
            onSelect={() => undefined}
            disabled
          />
        ))}
      </RowList>
    </>
  );
}
