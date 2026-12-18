import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ManualModule, ManualTopic } from '../../data/manual';
import { useGameStore } from '../../store';

/** Lightweight inline formatter for **bold**, `code`, and *italic* inside manual text. */
function RichText({ text }: { text: string }) {
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code key={key++} className="doc-inline-code mono">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return (
    <>
      {tokens.map((part, idx) => (
        <Fragment key={idx}>{part}</Fragment>
      ))}
    </>
  );
}

export function ManualDrawer() {
  const isOpen = useGameStore((s) => s.manualDrawerOpen);
  const manualModules = useGameStore((s) => s.manualModules);
  const activeModuleId = useGameStore((s) => s.manualModuleId);
  const activeTopicId = useGameStore((s) => s.manualTopicId);
  const readManualTopics = useGameStore((s) => s.readManualTopics);

  const selectManualTopic = useGameStore((s) => s.selectManualTopic);
  const toggleManualTopicRead = useGameStore((s) => s.toggleManualTopicRead);
  const closeManualDrawer = useGameStore((s) => s.closeManualDrawer);

  const [expandedModules, setExpandedModules] = useState<string[]>([activeModuleId]);
  const readerRef = useRef<HTMLDivElement | null>(null);

  const activeModule: ManualModule =
    manualModules.find((mod) => mod.id === activeModuleId) ?? manualModules[0]!;
  const activeTopic: ManualTopic =
    activeModule.topics.find((topic) => topic.id === activeTopicId) ??
    activeModule.topics[0]!;

  const isLetter = activeTopic.kind === 'letter';

  const flatLessons: Array<{ module: ManualModule; topic: ManualTopic }> = [];
  for (const mod of manualModules) {
    for (const topic of mod.topics) {
      if (topic.kind !== 'letter') {
        flatLessons.push({ module: mod, topic });
      }
    }
  }
  const currentLessonIdx = isLetter
    ? -1
    : flatLessons.findIndex((entry) => entry.topic.id === activeTopic.id);
  const prevEntry = currentLessonIdx > 0 ? flatLessons[currentLessonIdx - 1] ?? null : null;
  const nextEntry =
    currentLessonIdx >= 0 && currentLessonIdx < flatLessons.length - 1
      ? flatLessons[currentLessonIdx + 1] ?? null
      : null;

  const isTopicRead = readManualTopics.includes(activeTopic.id);
  const readLessonsCount = flatLessons.filter((entry) =>
    readManualTopics.includes(entry.topic.id),
  ).length;

  useEffect(() => {
    setExpandedModules((prev) =>
      prev.includes(activeModule.id) ? prev : [...prev, activeModule.id],
    );
  }, [activeModule.id]);

  useEffect(() => {
    if (readerRef.current) {
      readerRef.current.scrollTop = 0;
    }
  }, [activeTopic.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeManualDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, closeManualDrawer]);

  if (!isOpen) return null;

  const handleToggleModule = (moduleId: string) => {
    const isExpanded = expandedModules.includes(moduleId);
    if (isExpanded) {
      setExpandedModules((prev) => prev.filter((id) => id !== moduleId));
      return;
    }

    setExpandedModules((prev) => [...prev, moduleId]);
    const targetModule = manualModules.find((m) => m.id === moduleId);
    if (targetModule && activeModule.id !== moduleId && targetModule.topics[0]) {
      selectManualTopic(targetModule.id, targetModule.topics[0].id);
    }
  };

  const handleSelectTopic = (moduleId: string, topicId: string) => {
    selectManualTopic(moduleId, topicId);
    if (readerRef.current) {
      readerRef.current.scrollTop = 0;
    }
  };

  return (
    <aside
      className="manual-shell"
      role="complementary"
      aria-label="Manual del Técnico"
    >
      <header className="manual-shell__header">
        <div className="manual-shell__brand">
          <h2 className="manual-shell__title">Manual del Técnico</h2>
          <span className="manual-shell__subtitle">Guía teórica y procedimientos</span>
        </div>

        <div className="manual-shell__actions">
          <span className="manual-shell__progress mono" title="Temas teóricos repasados">
            {readLessonsCount}/{flatLessons.length} temas
          </span>
          <span className="manual-shell__esc mono">Esc</span>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={closeManualDrawer}
            title="Cerrar manual (Esc)"
            aria-label="Cerrar manual"
          >
            ×
          </button>
        </div>
      </header>

      <div className="manual-split">
        {/* Left Panel: Vertical Accordion Tree Index */}
        <nav className="manual-tree" aria-label="Índice del manual">
          <div className="manual-tree__label">Módulos</div>
          <ul className="manual-tree__modules">
            {manualModules.map((mod) => {
              const isExpanded = expandedModules.includes(mod.id);
              const hasActiveChild = activeModule.id === mod.id;

              return (
                <li key={mod.id} className="tree-module">
                  <button
                    type="button"
                    className={`tree-module__btn ${hasActiveChild ? 'has-active' : ''}`}
                    aria-expanded={isExpanded}
                    onClick={() => handleToggleModule(mod.id)}
                  >
                    <span className="tree-module__chevron mono" aria-hidden="true">
                      {isExpanded ? '▾' : '▸'}
                    </span>
                    <span className="tree-module__num mono">{mod.number}</span>
                    <span className="tree-module__title">{mod.title}</span>
                  </button>

                  {isExpanded && (
                    <ul className="tree-topics">
                      {mod.topics.map((topic) => {
                        const isSelected = activeTopic.id === topic.id;
                        const isRead =
                          topic.kind !== 'letter' && readManualTopics.includes(topic.id);
                        return (
                          <li key={topic.id}>
                            <button
                              type="button"
                              className={`tree-topic__btn ${isSelected ? 'is-active' : ''}`}
                              aria-current={isSelected ? 'page' : undefined}
                              onClick={() => handleSelectTopic(mod.id, topic.id)}
                            >
                              <span className="tree-topic__top">
                                {topic.code && (
                                  <span className="tree-topic__code mono">{topic.code}</span>
                                )}
                                {isRead && (
                                  <span className="tree-topic__check mono" aria-label="Leído">
                                    ✓
                                  </span>
                                )}
                              </span>
                              <span className="tree-topic__title">{topic.title}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Right Panel: Single Continuous Document Reader */}
        <div className="manual-reader" ref={readerRef}>
          {isLetter ? (
            /* Standalone Corporate Welcome Email Layout (no study pager) */
            <article className="doc-letter">
              <header className="doc-letter__head">
                <div className="doc-letter__bar">
                  <span className="badge badge--accent">{activeTopic.tag}</span>
                  {activeTopic.meta?.date && (
                    <span className="mono muted-text">{activeTopic.meta.date}</span>
                  )}
                </div>

                <h3 className="doc-letter__subject">
                  {activeTopic.meta?.subject ?? activeTopic.title}
                </h3>

                {activeTopic.meta?.from && (
                  <dl className="doc-letter__fields">
                    <div>
                      <dt>De</dt>
                      <dd>{activeTopic.meta.from}</dd>
                    </div>
                    {activeTopic.meta.to && (
                      <div>
                        <dt>Para</dt>
                        <dd>{activeTopic.meta.to}</dd>
                      </div>
                    )}
                  </dl>
                )}
              </header>

              <div className="doc-letter__body">
                {(activeTopic.body ?? []).map((paragraph, idx) => (
                  <p key={idx}>
                    <RichText text={paragraph} />
                  </p>
                ))}
              </div>
            </article>
          ) : (
            /* Structured Technical Study Lesson Layout */
            <article className="doc-page">
              {/* 1. Header + Learning Objective */}
              <header className="doc-header">
                <div className="doc-header__meta-row">
                  <div className="doc-header__meta">
                    <span className="badge badge--accent">{activeTopic.tag}</span>
                    {activeTopic.code && (
                      <span className="mono muted-text">{activeTopic.code}</span>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`doc-read-toggle mono ${isTopicRead ? 'is-read' : ''}`}
                    onClick={() => toggleManualTopicRead(activeTopic.id)}
                    title={
                      isTopicRead ? 'Marcar como pendiente de repaso' : 'Marcar tema como leído'
                    }
                  >
                    {isTopicRead ? '✓ Leído' : 'Marcar leído'}
                  </button>
                </div>

                <h3 className="doc-header__title">
                  {activeTopic.code ? (
                    <>
                      <span className="doc-header__code mono">{activeTopic.code}</span>
                      <span className="doc-header__dot"> · </span>
                    </>
                  ) : null}
                  {activeTopic.title}
                </h3>

                <p className="doc-header__lead">{activeTopic.summary}</p>

                {activeTopic.objective && (
                  <div className="doc-objective" role="note">
                    <span className="doc-objective__label mono">OBJETIVO</span>
                    <p className="doc-objective__text">
                      <RichText text={activeTopic.objective} />
                    </p>
                  </div>
                )}
              </header>

              {/* 2. Grouped Theory Subsections */}
              {activeTopic.sections && activeTopic.sections.length > 0 && (
                <div className="doc-body-groups">
                  {activeTopic.sections.map((section, secIdx) => (
                    <section key={secIdx} className="doc-group">
                      <h4 className="doc-group__heading">{section.heading}</h4>

                      {section.paragraphs && section.paragraphs.length > 0 && (
                        <div className="doc-prose">
                          {section.paragraphs.map((paragraph, pIdx) => (
                            <p key={pIdx}>
                              <RichText text={paragraph} />
                            </p>
                          ))}
                        </div>
                      )}

                      {section.bullets && section.bullets.length > 0 && (
                        <ul className="doc-bullets">
                          {section.bullets.map((bullet, bIdx) => (
                            <li key={bIdx}>
                              <RichText text={bullet} />
                            </li>
                          ))}
                        </ul>
                      )}

                      {section.keyPoints && section.keyPoints.length > 0 && (
                        <div className="doc-keypoints">
                          {section.keyPoints.map((kp, kpIdx) => (
                            <div key={kpIdx} className="doc-keypoint">
                              <div className="doc-keypoint__label">{kp.label}</div>
                              <p className="doc-keypoint__detail">
                                <RichText text={kp.detail} />
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {section.table && (
                        <div className="doc-table-wrap">
                          <table className="doc-table">
                            <thead>
                              <tr>
                                {section.table.headers.map((header, hIdx) => (
                                  <th key={hIdx}>{header}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {section.table.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx}>
                                      <RichText text={cell} />
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  ))}

                  {activeTopic.checklist && activeTopic.checklist.length > 0 && (
                    <section className="doc-checklist">
                      <div className="doc-checklist__title mono">PASOS CLAVE</div>
                      <ol>
                        {activeTopic.checklist.map((step, idx) => (
                          <li key={idx}>
                            <RichText text={step} />
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}
                </div>
              )}

              {/* 3. Examples Section */}
              {activeTopic.examples.length > 0 && (
                <section className="doc-section" aria-label="Ejemplos">
                  <h4 className="doc-section__heading">Ejemplos</h4>
                  <div className="doc-examples">
                    {activeTopic.examples.map((example) => (
                      <div key={example.id} className="doc-example">
                        <h5 className="doc-example__title">{example.title}</h5>
                        <p className="doc-example__context">
                          <RichText text={example.context} />
                        </p>
                        <pre className="doc-code mono">{example.snippet.join('\n')}</pre>
                        {example.note && (
                          <p className="doc-example__note">
                            <RichText text={example.note} />
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 4. Practical Cases Section */}
              {activeTopic.cases.length > 0 && (
                <section className="doc-section" aria-label="Casos prácticos">
                  <h4 className="doc-section__heading">Casos prácticos</h4>
                  <div className="doc-cases">
                    {activeTopic.cases.map((item, idx) => (
                      <details
                        key={`${activeTopic.id}-${item.id}`}
                        className="doc-case"
                        open={idx === 0}
                      >
                        <summary className="doc-case__summary">
                          <span className="doc-case__summary-title">{item.title}</span>
                        </summary>

                        <div className="doc-case__body">
                          <div className="doc-case__field">
                            <span className="doc-case__label doc-case__label--err">Síntoma</span>
                            <p>
                              <RichText text={item.symptom} />
                            </p>
                          </div>

                          <div className="doc-case__field">
                            <span className="doc-case__label doc-case__label--warn">Causa</span>
                            <p>
                              <RichText text={item.cause} />
                            </p>
                          </div>

                          <div className="doc-case__field">
                            <span className="doc-case__label doc-case__label--ok">Solución</span>
                            <ol className="doc-case__steps">
                              {item.steps.map((step, stepIdx) => (
                                <li key={stepIdx}>
                                  <RichText text={step} />
                                </li>
                              ))}
                            </ol>
                          </div>

                          {item.commands && item.commands.length > 0 && (
                            <pre className="doc-code mono">
                              {item.commands.map((cmd) => `$ ${cmd}`).join('\n')}
                            </pre>
                          )}
                        </div>
                      </details>
                    ))}
                  </div>
                </section>
              )}

              {/* 5. Sequential Study Pager (only for technical lessons) */}
              {(prevEntry || nextEntry) && (
                <nav className="doc-pager" aria-label="Navegación secuencial de lectura">
                  {prevEntry ? (
                    <button
                      type="button"
                      className="doc-pager__btn doc-pager__btn--prev"
                      onClick={() => handleSelectTopic(prevEntry.module.id, prevEntry.topic.id)}
                    >
                      <span className="doc-pager__dir">← Anterior</span>
                      <span className="doc-pager__label">
                        {prevEntry.topic.code ? `${prevEntry.topic.code} · ` : ''}
                        {prevEntry.topic.title}
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}

                  {nextEntry && (
                    <button
                      type="button"
                      className="doc-pager__btn doc-pager__btn--next"
                      onClick={() => handleSelectTopic(nextEntry.module.id, nextEntry.topic.id)}
                    >
                      <span className="doc-pager__dir">Siguiente tema →</span>
                      <span className="doc-pager__label">
                        {nextEntry.topic.code ? `${nextEntry.topic.code} · ` : ''}
                        {nextEntry.topic.title}
                      </span>
                    </button>
                  )}
                </nav>
              )}
            </article>
          )}
        </div>
      </div>
    </aside>
  );
}
