import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { formatPromptPath } from '../../types/domain';
import { useGameStore } from '../../store';

export interface TerminalAppProps {
  nodeId: string;
  focused: boolean;
}

function getCursorLineCol(text: string, selectionStart: number): { line: number; col: number } {
  const before = text.slice(0, selectionStart);
  const lines = before.split('\n');
  return {
    line: lines.length,
    col: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

export function TerminalApp({ nodeId, focused }: TerminalAppProps) {
  const nodes = useGameStore((s) => s.nodes);
  const terminalSessions = useGameStore((s) => s.terminalSessions);
  const terminalHistory = useGameStore((s) => s.terminalHistory);
  const terminalCwd = useGameStore((s) => s.terminalCwd);
  const terminalEditor = useGameStore((s) => s.terminalEditor);
  const runningPingNodes = useGameStore((s) => s.runningPingNodes);
  const runTerminalCommand = useGameStore((s) => s.runTerminalCommand);
  const cancelTerminalPing = useGameStore((s) => s.cancelTerminalPing);
  const saveTerminalEditorFile = useGameStore((s) => s.saveTerminalEditorFile);
  const closeTerminalEditor = useGameStore((s) => s.closeTerminalEditor);

  const [inputValue, setInputValue] = useState('');
  const [historyCursor, setHistoryCursor] = useState<number | null>(null);

  // Embedded nano editor state
  const activeEditor = terminalEditor[nodeId] ?? null;
  const [draftContent, setDraftContent] = useState('');
  const [editorStatus, setEditorStatus] = useState<string>('');
  const [isDirty, setIsDirty] = useState(false);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const node = nodes.find((item) => item.id === nodeId);
  const lines = terminalSessions[nodeId] ?? [];
  const commandHistory = terminalHistory[nodeId] ?? [];
  const cwd = terminalCwd[nodeId] ?? '/root';
  const isPinging = runningPingNodes.includes(nodeId);

  useEffect(() => {
    if (activeEditor) {
      setDraftContent(activeEditor.content);
      setIsDirty(false);
      setCursorPos({ line: 1, col: 1 });
      setEditorStatus(activeEditor.isNewFile ? '[ Archivo nuevo ]' : '[ Leído correctamente ]');
      requestAnimationFrame(() => editorRef.current?.focus());
    }
  }, [activeEditor?.path]);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [lines.length, activeEditor]);

  useEffect(() => {
    if (focused && !activeEditor) {
      inputRef.current?.focus();
    }
  }, [focused, activeEditor]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    runTerminalCommand(nodeId, trimmed);
    setInputValue('');
    setHistoryCursor(null);
  };

  const handleShellKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey && event.key.toLowerCase() === 'c' && isPinging) {
      event.preventDefault();
      cancelTerminalPing(nodeId);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (commandHistory.length === 0) return;
      event.preventDefault();
      const nextCursor =
        historyCursor === null
          ? commandHistory.length - 1
          : Math.max(0, historyCursor - 1);
      setHistoryCursor(nextCursor);
      setInputValue(commandHistory[nextCursor] ?? '');
    } else if (event.key === 'ArrowDown') {
      if (historyCursor === null) return;
      event.preventDefault();
      if (historyCursor >= commandHistory.length - 1) {
        setHistoryCursor(null);
        setInputValue('');
      } else {
        const nextCursor = historyCursor + 1;
        setHistoryCursor(nextCursor);
        setInputValue(commandHistory[nextCursor] ?? '');
      }
    }
  };

  const updateCursorFromElement = (el: HTMLTextAreaElement, textOverride?: string) => {
    const text = textOverride ?? el.value;
    setCursorPos(getCursorLineCol(text, el.selectionStart));
  };

  const handleNanoSave = async () => {
    const res = await saveTerminalEditorFile(nodeId, draftContent);
    if (res.ok) {
      setIsDirty(false);
      setEditorStatus(`[ Escritas ${res.linesWritten} líneas en ${activeEditor?.path ?? ''} ]`);
    } else {
      setEditorStatus('[ Error al guardar el archivo ]');
    }
  };

  const handleNanoExit = () => {
    closeTerminalEditor(nodeId);
  };

  /** Toggles "#" comment cleanly on all selected lines without breaking YAML indentation. */
  const handleToggleComment = () => {
    const el = editorRef.current;
    if (!el) return;

    const selStart = el.selectionStart;
    const selEnd = el.selectionEnd;

    const lineStart = draftContent.lastIndexOf('\n', selStart - 1) + 1;
    const rawLineEnd = draftContent.indexOf('\n', selEnd);
    const lineEnd = rawLineEnd === -1 ? draftContent.length : rawLineEnd;

    const block = draftContent.slice(lineStart, lineEnd);
    const blockLines = block.split('\n');
    const allCommented = blockLines.every((line) => /^\s*#/.test(line) || line.trim() === '');

    const transformed = blockLines.map((line) => {
      if (line.trim() === '') return line;
      if (allCommented) {
        // Remove "#" right after leading spaces (preserving exact indentation)
        return line.replace(/^(\s*)#/, '$1');
      }
      return line.replace(/^(\s*)/, '$1#');
    });

    const replacement = transformed.join('\n');
    const updated = `${draftContent.slice(0, lineStart)}${replacement}${draftContent.slice(lineEnd)}`;
    const nextCursor = lineStart + replacement.length;

    setDraftContent(updated);
    setIsDirty(true);
    setEditorStatus('');
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = lineStart;
      el.selectionEnd = nextCursor;
      setCursorPos(getCursorLineCol(updated, nextCursor));
    });
  };

  const handleNanoKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = event.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    // Tab -> insert 2 spaces; Shift+Tab -> remove up to 2 leading spaces on current line
    if (event.key === 'Tab') {
      event.preventDefault();
      if (event.shiftKey) {
        const lineStart = draftContent.lastIndexOf('\n', start - 1) + 1;
        const linePrefix = draftContent.slice(lineStart, lineStart + 2);
        const removeCount = linePrefix === '  ' ? 2 : linePrefix.startsWith(' ') ? 1 : 0;
        if (removeCount === 0) return;
        const updated = `${draftContent.slice(0, lineStart)}${draftContent.slice(lineStart + removeCount)}`;
        const nextPos = Math.max(lineStart, start - removeCount);
        setDraftContent(updated);
        setIsDirty(true);
        requestAnimationFrame(() => {
          el.selectionStart = nextPos;
          el.selectionEnd = nextPos;
          setCursorPos(getCursorLineCol(updated, nextPos));
        });
      } else {
        const updated = `${draftContent.slice(0, start)}  ${draftContent.slice(end)}`;
        const nextPos = start + 2;
        setDraftContent(updated);
        setIsDirty(true);
        requestAnimationFrame(() => {
          el.selectionStart = nextPos;
          el.selectionEnd = nextPos;
          setCursorPos(getCursorLineCol(updated, nextPos));
        });
      }
      return;
    }

    // Enter -> auto-indent matching current line (+2 spaces if line ends with ":")
    if (event.key === 'Enter') {
      event.preventDefault();
      const lineStart = draftContent.lastIndexOf('\n', start - 1) + 1;
      const currentLine = draftContent.slice(lineStart, start);
      const leadingSpaces = /^(\s*)/.exec(currentLine)?.[1] ?? '';
      const trimmedLine = currentLine.trim();
      const extraIndent = trimmedLine.endsWith(':') && !trimmedLine.startsWith('#') ? '  ' : '';
      const insertion = `\n${leadingSpaces}${extraIndent}`;
      const updated = `${draftContent.slice(0, start)}${insertion}${draftContent.slice(end)}`;
      const nextPos = start + insertion.length;
      setDraftContent(updated);
      setIsDirty(true);
      requestAnimationFrame(() => {
        el.selectionStart = nextPos;
        el.selectionEnd = nextPos;
        setCursorPos(getCursorLineCol(updated, nextPos));
      });
      return;
    }

    // Ctrl+/ -> toggle comment on current line or selection
    if (event.ctrlKey && event.key === '/') {
      event.preventDefault();
      handleToggleComment();
      return;
    }

    if (event.ctrlKey && (event.key.toLowerCase() === 'o' || event.key.toLowerCase() === 's')) {
      event.preventDefault();
      handleNanoSave();
      return;
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'x') {
      event.preventDefault();
      if (isDirty) {
        saveTerminalEditorFile(nodeId, draftContent);
      }
      handleNanoExit();
    }
  };

  const promptHost = node?.hostname ?? nodeId;
  const promptDir = formatPromptPath(cwd);

  if (activeEditor) {
    const lineCount = Math.max(1, draftContent.split('\n').length);

    return (
      <div className="terminal-app terminal-nano mono">
        <div className="nano-topbar">
          <span>GNU nano 7.2</span>
          <span className="nano-topbar__file">{activeEditor.path}</span>
          <span className="nano-topbar__state">{isDirty ? 'Modificado' : 'Guardado'}</span>
        </div>

        <div className="nano-editor-wrap">
          <div className="nano-gutter" ref={gutterRef} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, idx) => (
              <div
                key={idx + 1}
                className={`nano-gutter__num ${cursorPos.line === idx + 1 ? 'is-current' : ''}`}
              >
                {idx + 1}
              </div>
            ))}
          </div>

          <textarea
            ref={editorRef}
            className="nano-textarea mono"
            value={draftContent}
            onChange={(event) => {
              setDraftContent(event.target.value);
              setIsDirty(true);
              setEditorStatus('');
              updateCursorFromElement(event.currentTarget, event.target.value);
            }}
            onKeyDown={handleNanoKeyDown}
            onKeyUp={(event) => updateCursorFromElement(event.currentTarget)}
            onClick={(event) => updateCursorFromElement(event.currentTarget)}
            onScroll={(event) => {
              if (gutterRef.current) {
                gutterRef.current.scrollTop = event.currentTarget.scrollTop;
              }
            }}
            spellCheck={false}
            wrap="off"
            aria-label={`Editor nano para ${activeEditor.path}`}
          />
        </div>

        <div className="nano-status">
          <span>{editorStatus || 'Enter auto-indenta · Tab = 2 espacios · Shift+Tab desindenta'}</span>
          <span className="nano-status__pos">
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
        </div>

        <div className="nano-footer">
          <button type="button" className="nano-key-btn mono" onClick={handleNanoSave}>
            <span>^O</span> Guardar
          </button>
          <button
            type="button"
            className="nano-key-btn mono"
            onClick={() => {
              if (isDirty) saveTerminalEditorFile(nodeId, draftContent);
              handleNanoExit();
            }}
          >
            <span>^X</span> Guardar y Salir
          </button>
          <button type="button" className="nano-key-btn mono" onClick={handleToggleComment}>
            <span>^/</span> Comentar línea
          </button>
          <button type="button" className="nano-key-btn mono" onClick={handleNanoExit}>
            Salir sin guardar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="terminal-app"
      onClick={() => {
        if (window.getSelection()?.toString() === '') {
          inputRef.current?.focus();
        }
      }}
    >
      {/* Dedicated SSH Session Status Bar */}
      <div className="terminal-bar">
        <div className="terminal-bar__session mono">
          SSH: <strong>root@{promptHost}</strong> · {node?.ip ?? 'sin-ip'}
        </div>
        <span
          className={`terminal-status mono ${
            node?.status === 'ERROR' ? 'is-err' : 'is-ok'
          }`}
        >
          {node?.status === 'ERROR' ? 'ERR' : 'ONLINE'}
        </span>
      </div>

      {/* Scrollable Output */}
      <div className="terminal-output mono" ref={scrollRef} aria-live="polite">
        {lines.map((line) => (
          <div key={line.id} className={`terminal-line terminal-line--${line.kind}`}>
            {line.kind === 'command' ? (
              <>
                <span className="terminal-prompt">#</span> {line.text}
              </>
            ) : (
              line.text
            )}
          </div>
        ))}
      </div>

      {/* Interactive Command Input */}
      <form className="terminal-form mono" onSubmit={handleSubmit}>
        <span className="terminal-prompt" aria-hidden="true">
          root@{promptHost}:{promptDir}#
        </span>
        <input
          ref={inputRef}
          type="text"
          className="terminal-input"
          value={inputValue}
          onChange={(event) => {
            setInputValue(event.target.value);
            setHistoryCursor(null);
          }}
          onKeyDown={handleShellKeyDown}
          placeholder={
            isPinging
              ? 'Ping en curso... pulsa Ctrl+C para detener'
              : 'ping -c 4 tickets.vertice.local, dig tickets.vertice.local, nano /etc/netplan/01-netcfg.yaml...'
          }
          autoComplete="off"
          spellCheck={false}
          aria-label={`Comando para ${promptHost}`}
        />
        {isPinging && (
          <button
            type="button"
            className="terminal-stop-btn mono"
            onClick={() => cancelTerminalPing(nodeId)}
            title="Detener ping (Ctrl+C)"
          >
            ^C Detener
          </button>
        )}
      </form>

      <div className="terminal-hint mono">
        Ubuntu (root): <span>ping [-c N] &lt;ip|dominio&gt;</span> · <span>dig &lt;dominio&gt;</span> ·{' '}
        <span>nano /etc/netplan/01-netcfg.yaml</span> · <span>netplan apply</span> · <span>ip a</span>
      </div>
    </div>
  );
}
