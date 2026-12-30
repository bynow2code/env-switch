import { useEffect } from 'react'

/**
 * 桌面端风格确认对话框（替代 iOS 风毛玻璃大圆角与原生 window.confirm）。
 * Esc 在捕获阶段拦截并 stopImmediatePropagation，避免同时触发下层弹窗的 Esc 关闭。
 * @param {{
 *   title: string,
 *   message: string,
 *   detail?: string,
 *   confirmText: string,
 *   cancelText: string,
 *   danger?: boolean,
 *   onConfirm: () => void,
 *   onCancel: () => void
 * }} props
 */
export default function ConfirmDialog({ title, message, detail, confirmText, cancelText, danger = false, onConfirm, onCancel }) {
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      e.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onCancel])

  return (
    <div className="dialog-overlay confirm-overlay" onClick={onCancel}>
      <div className="dialog confirm-dialog" role="alertdialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="confirm-head">
          <span className={`confirm-icon ${danger ? 'confirm-icon-danger' : 'confirm-icon-info'}`}>
            {danger ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
            )}
          </span>
          <h3 className="confirm-title">{title}</h3>
        </div>
        <p className="confirm-body-text">{message}</p>
        {detail && <div className="confirm-detail">{detail}</div>}
        <div className="confirm-actions">
          <button type="button" className="confirm-btn confirm-btn-cancel" onClick={onCancel} autoFocus>{cancelText}</button>
          <button type="button" className={`confirm-btn ${danger ? 'confirm-btn-danger' : 'confirm-btn-primary'}`} onClick={onConfirm}>{confirmText}</button>
        </div>
      </div>
    </div>
  )
}
