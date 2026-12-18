import type { ReactNode } from 'react';
import type { WindowId } from '../../store';

export interface WindowProps {
  id: WindowId;
  title: string;
  headerExtra?: ReactNode;
  focused: boolean;
  monocle: boolean;
  canMovePrev: boolean;
  canMoveNext: boolean;
  className?: string;
  onFocus: (id: WindowId) => void;
  onMove: (id: WindowId, direction: -1 | 1) => void;
  onMinimize: (id: WindowId) => void;
  onToggleMonocle: (id: WindowId) => void;
  onClose: (id: WindowId) => void;
  children: ReactNode;
}

export function Window({
  id,
  title,
  headerExtra,
  focused,
  monocle,
  canMovePrev,
  canMoveNext,
  className = '',
  onFocus,
  onMove,
  onMinimize,
  onToggleMonocle,
  onClose,
  children,
}: WindowProps) {
  return (
    <section
      className={`os-window ${focused ? 'os-window--focused' : ''} ${
        monocle ? 'os-window--monocle' : ''
      } ${className}`.trim()}
      aria-label={title}
      onMouseDown={() => onFocus(id)}
    >
      <header
        className="os-window__titlebar"
        onDoubleClick={() => onToggleMonocle(id)}
      >
        <div className="os-window__title-group">
          <span className={`os-window__led ${focused ? 'is-focused' : ''}`} aria-hidden="true" />
          <h2 className="os-window__title">{title}</h2>
          {headerExtra && <div className="os-window__header-extra">{headerExtra}</div>}
        </div>

        <div className="os-window__controls">
          {(canMovePrev || canMoveNext) && !monocle && (
            <>
              <button
                type="button"
                className="os-win-btn"
                title="Mover panel a la izquierda"
                aria-label={`Mover ${title} a la izquierda`}
                disabled={!canMovePrev}
                onClick={(e) => {
                  e.stopPropagation();
                  onMove(id, -1);
                }}
              >
                ←
              </button>
              <button
                type="button"
                className="os-win-btn"
                title="Mover panel a la derecha"
                aria-label={`Mover ${title} a la derecha`}
                disabled={!canMoveNext}
                onClick={(e) => {
                  e.stopPropagation();
                  onMove(id, 1);
                }}
              >
                →
              </button>
            </>
          )}
          <button
            type="button"
            className="os-win-btn"
            title="Minimizar a la barra inferior"
            aria-label={`Minimizar ${title}`}
            onClick={(e) => {
              e.stopPropagation();
              onMinimize(id);
            }}
          >
            _
          </button>
          <button
            type="button"
            className="os-win-btn"
            title={monocle ? 'Volver a mosaico' : 'Pantalla completa en el espacio'}
            aria-label={monocle ? `Restaurar mosaico de ${title}` : `Expandir ${title}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMonocle(id);
            }}
          >
            {monocle ? '❐' : '□'}
          </button>
          <button
            type="button"
            className="os-win-btn os-win-btn--close"
            title="Cerrar"
            aria-label={`Cerrar ${title}`}
            onClick={(e) => {
              e.stopPropagation();
              onClose(id);
            }}
          >
            ×
          </button>
        </div>
      </header>

      <div className="os-window__body">{children}</div>
    </section>
  );
}
