/** Just enough Markdown for the notes file: headings, lists, tables, bold. */
export function Notes({ markdown }: { markdown: string }) {
  const bold = (text: string) => text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
  return (
    <div className="notes">
      {markdown.split('\n').map((raw, i) => {
        const line = raw.trimEnd();
        if (!line || /^\|\s*-/.test(line)) return null;
        if (line.startsWith('# ')) return <h1 key={i}>{line.slice(2)}</h1>;
        if (line.startsWith('## ')) return <h2 key={i}>{line.slice(3)}</h2>;
        if (line.startsWith('- ')) return <p key={i} className="bullet">{bold(line.slice(2))}</p>;
        if (line.startsWith('|')) {
          const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
          return <p key={i} className="row">{cells.map((cell, c) => <span key={c}>{cell}</span>)}</p>;
        }
        return <p key={i}>{bold(line)}</p>;
      })}
    </div>
  );
}
