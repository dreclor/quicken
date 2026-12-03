// The meeting summary people see when the call ends: the outcome first, then what to act on,
// then how the meeting went. The full transcript is tucked away at the bottom.

import type { ReactNode } from 'react';
import type { Report } from './quicken';

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="report-section">
      <h3>{title}{count !== undefined && <span>{count}</span>}</h3>
      {children}
    </section>
  );
}

export function ReportView({ report }: { report: Report }) {
  const loose = report.actions.filter(action => action.owner === 'Unassigned' || action.due === 'No date').length;
  const stats = [
    { label: report.decisions.length === 1 ? 'Decision' : 'Decisions', value: report.decisions.length },
    { label: report.actions.length === 1 ? 'Action item' : 'Action items', value: report.actions.length, note: loose ? `${loose} need${loose === 1 ? 's' : ''} an owner or date` : '' },
    { label: report.openQuestions.length === 1 ? 'Open question' : 'Open questions', value: report.openQuestions.length },
    { label: report.spoke.length === 1 ? 'Time Quicken spoke' : 'Times Quicken spoke', value: report.spoke.length }
  ];
  return (
    <div className="report">
      <div className="report-hero">
        <div className="report-goal">{report.goal}</div>
        <h2>{report.headline || report.goal}</h2>
        <p>{report.summary}</p>
      </div>

      <div className="report-stats">
        {stats.map(stat => (
          <div key={stat.label} className={stat.note ? 'warn' : ''}>
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
            {stat.note && <em>{stat.note}</em>}
          </div>
        ))}
      </div>

      {report.insights.length > 0 && (
        <Section title="Insights">
          <div className="report-insights">
            {report.insights.map(item => <div key={item.title}><strong>{item.title}</strong><p>{item.detail}</p></div>)}
          </div>
        </Section>
      )}

      <Section title="Decisions" count={report.decisions.length}>
        {report.decisions.length
          ? <ul className="report-list done">{report.decisions.map(item => <li key={item}>{item}</li>)}</ul>
          : <p className="report-none">Nothing was decided.</p>}
      </Section>

      <Section title="Action items" count={report.actions.length}>
        {report.actions.length
          ? <ul className="report-actions">
              {report.actions.map(action => (
                <li key={action.task}>
                  <span>{action.task}</span>
                  <span className={`chip ${action.owner === 'Unassigned' ? 'missing' : ''}`}>{action.owner === 'Unassigned' ? 'No owner' : action.owner}</span>
                  <span className={`chip ${action.due === 'No date' ? 'missing' : ''}`}>{action.due}</span>
                </li>
              ))}
            </ul>
          : <p className="report-none">No tasks were taken on.</p>}
      </Section>

      {report.openQuestions.length > 0 && (
        <Section title="Still open" count={report.openQuestions.length}>
          <ul className="report-list open">{report.openQuestions.map(item => <li key={item}>{item}</li>)}</ul>
        </Section>
      )}

      {report.spoke.length > 0 && (
        <Section title="When Quicken spoke" count={report.spoke.length}>
          <ol className="report-spoke">
            {report.spoke.map((line, index) => <li key={index}><time>{line.at}</time><span>{line.text}</span></li>)}
          </ol>
        </Section>
      )}

      <details className="report-transcript">
        <summary>Full transcript <span>{report.transcript.length} lines</span></summary>
        {report.transcript.length
          ? report.transcript.map((turn, index) => (
              <p key={index} className={turn.quicken ? 'quicken' : ''}><time>{turn.at}</time>{turn.quicken && <strong>Quicken</strong>}{turn.text}</p>
            ))
          : <p>Nothing was captured.</p>}
      </details>
    </div>
  );
}
