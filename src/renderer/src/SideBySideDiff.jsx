import { useState, useEffect, useMemo, useRef } from 'react'
import { projectsApi } from './api'
import { t } from '../../shared/i18n'
import { alignLines, computeHunks, applyHunkLeftToRight, applyHunkRightToLeft } from '../../shared/diff'
import { tokenizeEnvLine, parseEnvDoc, serializeEnvDoc } from '../../shared/envFormat'
import { toUserMessage } from './utils/toUserMessage'
import ConfirmDialog from './ConfirmDialog'

/**
 * PhpStorm 风格左右并排对比编辑器：左为当前 .env，右为指定 .env.xxx，两侧可直接编辑、各自独立保存。
 * @param {{
 *   projectId: string,
 *   initialRightFile: string,
 *   envFiles: string[],
 *   lang: import('../../shared/i18n').AppLanguage,
 *   onClose: () => void,
 *   onSaved: (projectId: string) => void,
 *   onToast: (text: string, ok: boolean) => void,
 *   editOnly?: boolean
 * }} props
 */
export default function SideBySideDiff({ projectId, initialRightFile, envFiles, lang, onClose, onSaved, onToast, editOnly = false }) {
  /**
   * @param {import('../../shared/i18n').MessageKey} key
   * @param {Record<string, string | number>} [vars]
   */
  const tr = (key, vars) => t(lang, key, vars)
  const [rightFile, setRightFile] = useState(initialRightFile)
  const loadSeqRef = useRef(0)
  const [leftLines, setLeftLines] = useState(/** @type {string[]} */ ([]))
  const [rightLines, setRightLines] = useState(/** @type {string[]} */ ([]))
  const [savedLeft, setSavedLeft] = useState('')
  const [savedRight, setSavedRight] = useState('')
  const [leftMeta, setLeftMeta] = useState({ eol: /** @type {'\r\n' | '\n'} */ ('\n'), trailing: false })
  const [rightMeta, setRightMeta] = useState({ eol: /** @type {'\r\n' | '\n'} */ ('\n'), trailing: false })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [savingSide, setSavingSide] = useState(/** @type {null | 'left' | 'right'} */ (null))
  const [errorSide, setErrorSide] = useState(/** @type {null | 'left' | 'right'} */ (null))
  const [saveError, setSaveError] = useState('')
  const [confirmBox, setConfirmBox] = useState(/** @type {null | { title: string, message: string, detail?: string, run: () => void }} */ (null))

  const leftBoxRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const rightBoxRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const midBoxRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const leftInputRefs = useRef(/** @type {(HTMLInputElement | null)[]} */ ([]))
  const rightInputRefs = useRef(/** @type {(HTMLInputElement | null)[]} */ ([]))

  /**
   * @param {string} rightName
   * @param {boolean} [keepLeft] 切换右侧对比文件时保留左侧未保存编辑
   */
  const loadCompare = async (rightName, keepLeft = false) => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    setLoadError('')
    setErrorSide(null)
    try {
      if (editOnly) {
        const d = await projectsApi.viewFile(projectId, '.env')
        if (seq !== loadSeqRef.current) return
        const ld = parseEnvDoc(d.content)
        setLeftLines(ld.lines)
        setLeftMeta({ eol: ld.eol, trailing: ld.trailing })
        setSavedLeft(d.content)
        return
      }
      const d = await projectsApi.viewFile(projectId, rightName)
      if (seq !== loadSeqRef.current) return // 已有更新的加载请求，丢弃过期响应防串文件
      const ld = parseEnvDoc(d.currentContent)
      const rd = parseEnvDoc(d.content)
      if (!keepLeft) {
        setLeftLines(ld.lines)
        setLeftMeta({ eol: ld.eol, trailing: ld.trailing })
        setSavedLeft(d.currentContent)
      }
      setRightLines(rd.lines)
      setRightMeta({ eol: rd.eol, trailing: rd.trailing })
      setSavedRight(d.content)
    } catch (e) {
      if (seq !== loadSeqRef.current) return
      setLoadError(toUserMessage(e))
    } finally {
      if (seq === loadSeqRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    void loadCompare(editOnly ? '.env' : initialRightFile)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const leftText = serializeEnvDoc(leftLines, leftMeta.eol, leftMeta.trailing)
  const rightText = serializeEnvDoc(rightLines, rightMeta.eol, rightMeta.trailing)
  const leftDirty = leftText !== savedLeft
  const rightDirty = rightText !== savedRight

  const handleClose = () => {
    if (leftDirty || rightDirty) {
      const dirtyNames = [leftDirty ? '.env' : null, rightDirty ? rightFile : null].filter(Boolean).join(', ')
      setConfirmBox({ title: tr('discardTitle'), message: tr('confirmDiscardClose'), detail: dirtyNames, run: () => onClose() })
      return
    }
    onClose()
  }

  // Esc 与点「关闭」一致：确认框已打开时交给确认框自己处理 Esc
  useEffect(() => {
    const onKey = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape' && !confirmBox) handleClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const applySwitchRight = (/** @type {string} */ next) => {
    setRightFile(next)
    void loadCompare(next, true)
  }

  const handleSwitchRight = (/** @type {string} */ next) => {
    if (!next || next === rightFile) return
    if (rightDirty) {
      setConfirmBox({ title: tr('discardTitle'), message: tr('confirmDiscardSwitch'), detail: rightFile, run: () => applySwitchRight(next) })
      return
    }
    applySwitchRight(next)
  }

  const saveSide = async (/** @type {'left' | 'right'} */ side) => {
    const isLeft = side === 'left'
    const content = isLeft ? leftText : rightText
    const targetFile = isLeft ? '.env' : rightFile
    setSavingSide(side)
    setErrorSide(null)
    setSaveError('')
    try {
      await projectsApi.saveFile(projectId, targetFile, content)
      if (isLeft) setSavedLeft(content)
      else setSavedRight(content)
      onSaved(projectId)
      onToast(t(lang, 'fileSavedMsg'), true)
    } catch (e) {
      setErrorSide(side)
      setSaveError(toUserMessage(e))
    } finally {
      setSavingSide(null)
    }
  }

  const rows = useMemo(() => alignLines(leftLines, rightLines), [leftLines, rightLines])
  let lCount = 0
  let rCount = 0
  const hunks = useMemo(() => computeHunks(leftLines, rightLines), [leftLines, rightLines])
  const hunkByStartRow = useMemo(() => new Map(hunks.map(h => [h.rowStart, h])), [hunks])

  /**
   * @param {'left' | 'right'} direction 目标侧
   * @param {import('../../shared/diff').DiffHunk} h
   */
  const applyMerge = (direction, h) => {
    if (direction === 'right') setRightLines(arr => applyHunkLeftToRight(leftLines, arr, h))
    else setLeftLines(arr => applyHunkRightToLeft(arr, rightLines, h))
  }

  const viewRows = rows.map((row) => {
    const lIdx = row.left !== null ? lCount++ : -1
    const rIdx = row.right !== null ? rCount++ : -1
    return { left: row.left, right: row.right, lIdx, rIdx, lNo: lIdx >= 0 ? lIdx + 1 : '', rNo: rIdx >= 0 ? rIdx + 1 : '' }
  })

  /**
   * @param {'left' | 'right'} side
   * @param {number} idx
   */
  const editLine = (side, idx, /** @type {string} */ value) => {
    const setter = side === 'left' ? setLeftLines : setRightLines
    setter(arr => arr.map((v, i) => (i === idx ? value : v)))
  }

  /**
   * @param {'left' | 'right'} side
   * @param {number} idx
   * @param {React.KeyboardEvent<HTMLInputElement>} e
   */
  const onLineKeyDown = (side, idx, e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const setter = side === 'left' ? setLeftLines : setRightLines
      const refs = side === 'left' ? leftInputRefs : rightInputRefs
      setter(arr => [...arr.slice(0, idx + 1), '', ...arr.slice(idx + 1)])
      requestAnimationFrame(() => refs.current[idx + 1]?.focus())
    } else if (e.key === 'Backspace' && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0 && idx > 0) {
      e.preventDefault()
      const lines = side === 'left' ? leftLines : rightLines
      const setter = side === 'left' ? setLeftLines : setRightLines
      const refs = side === 'left' ? leftInputRefs : rightInputRefs
      const prevLen = lines[idx - 1].length
      setter(arr => arr.filter((_, i) => i !== idx).map((v, i) => (i === idx - 1 ? v + lines[idx] : v)))
      requestAnimationFrame(() => {
        const el = refs.current[idx - 1]
        if (el) { el.focus(); el.setSelectionRange(prevLen, prevLen) }
      })
    }
  }

  /**
   * @param {'left' | 'right'} side
   * @param {number} idx
   * @param {React.ClipboardEvent<HTMLInputElement>} e
   */
  const onLinePaste = (side, idx, e) => {
    const text = e.clipboardData.getData('text/plain').replace(/\r\n/g, '\n')
    if (!text.includes('\n')) return
    e.preventDefault()
    const el = e.currentTarget
    const cur = side === 'left' ? leftLines[idx] : rightLines[idx]
    const combined = cur.slice(0, el.selectionStart ?? 0) + text + cur.slice(el.selectionEnd ?? cur.length)
    const parts = combined.split('\n')
    const setter = side === 'left' ? setLeftLines : setRightLines
    const refs = side === 'left' ? leftInputRefs : rightInputRefs
    setter(arr => [...arr.slice(0, idx), ...parts, ...arr.slice(idx + 1)])
    requestAnimationFrame(() => {
      const targetIdx = idx + parts.length - 1
      const target = refs.current[targetIdx]
      if (target) { target.focus(); const end = target.value.length; target.setSelectionRange(end, end) }
    })
  }

  /** @param {React.UIEvent<HTMLDivElement>} e */
  const syncScroll = (e) => {
    const top = e.currentTarget.scrollTop
    if (leftBoxRef.current) leftBoxRef.current.scrollTop = top
    if (rightBoxRef.current) rightBoxRef.current.scrollTop = top
    if (midBoxRef.current) midBoxRef.current.scrollTop = top
  }

  const renderPane = (/** @type {'left' | 'right'} */ side) => {
    const isLeft = side === 'left'
    const dirty = isLeft ? leftDirty : rightDirty
    const saving = savingSide === side
    const paneRows = editOnly && isLeft ? leftLines.map((val, i) => ({ left: val, right: val, lIdx: i, rIdx: i, lNo: i + 1, rNo: i + 1 })) : viewRows
    return (
      <div className="compare-pane">
        <div className="compare-pane-head">
          {isLeft ? (
            <span className="compare-pane-name">.env</span>
          ) : (
            <select className="compare-file-select" value={rightFile} onChange={e => handleSwitchRight(e.target.value)} aria-label="compare-file-select" disabled={savingSide !== null || loading}>
              {(envFiles.length ? envFiles : [rightFile]).map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          )}
          <div className="compare-pane-btns">
            {dirty && <span className="unsaved-dot" title={tr('unsavedTip')}>●</span>}
            <button
              type="button"
              className="btn-confirm small-btn"
              onClick={() => void saveSide(side)}
              disabled={!dirty || saving || savingSide !== null || loading}
            >
              {saving ? tr('saving') : tr('saveBtn')}
            </button>
          </div>
        </div>
        {errorSide === side && saveError && <div className="error-msg compare-err-overlay">{saveError}</div>}
        <div
          className="compare-body"
          ref={isLeft ? leftBoxRef : rightBoxRef}
          onScroll={syncScroll}
        >
          {paneRows.map((r, rowIdx) => {
            const val = isLeft ? r.left : r.right
            const idx = isLeft ? r.lIdx : r.rIdx
            // 左右相等普通；不等时左侧非空标红、右侧非空标绿，空位显示斜纹占位行
            const rowKind = r.left === r.right ? 'cmp-same' : (isLeft ? (val !== null ? 'cmp-del' : 'cmp-gap') : (val !== null ? 'cmp-add' : 'cmp-gap'))
            return rowKind === 'cmp-gap' ? (
              <div key={rowIdx} className="cmp-row cmp-gap"><span className="cmp-lno"></span></div>
            ) : (
              <div key={rowIdx} className={`cmp-row ${rowKind}`}>
                <span className="cmp-lno">{isLeft ? r.lNo : r.rNo}</span>
                <div className="cmp-editor">
                  <div className="cmp-hl" aria-hidden="true">
                    <code>
                      {tokenizeEnvLine(val ?? '').map((tk, ti) => (
                        <span key={ti} className={`tok-${tk.type}`}>{tk.text}</span>
                      ))}
                    </code>
                  </div>
                  <input
                    ref={el => { (isLeft ? leftInputRefs : rightInputRefs).current[idx] = el }}
                    className="cmp-input"
                    value={val ?? ''}
                    spellCheck={false}
                    onChange={e => editLine(side, idx, e.target.value)}
                    onScroll={e => {
                      const hl = e.currentTarget.parentElement?.querySelector('.cmp-hl')
                      if (hl) hl.scrollLeft = e.currentTarget.scrollLeft
                    }}
                    onKeyDown={e => onLineKeyDown(side, idx, e)}
                    onPaste={e => onLinePaste(side, idx, e)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <>
    <div className="dialog diff-dialog compare-dialog" onClick={e => e.stopPropagation()}>
      <div className="compare-title-row">
        <h2>{editOnly ? tr('editEnvTitle') : tr('compareTitle')}</h2>
        {!editOnly && (
        <div className="compare-bulk-actions">
          <button type="button" className="bulk-btn" title={tr('applyAllToLeftTitle')} onClick={() => { setLeftLines([...rightLines]); setLeftMeta({ ...rightMeta }) }} disabled={loading || savingSide !== null || leftText === rightText}>{tr('applyAllToLeft')}</button>
          <button type="button" className="bulk-btn" title={tr('applyAllToRightTitle')} onClick={() => { setRightLines([...leftLines]); setRightMeta({ ...leftMeta }) }} disabled={loading || savingSide !== null || leftText === rightText}>{tr('applyAllToRight')}</button>
        </div>
        )}
      </div>
      {loading ? (
        <p>{tr('loading')}</p>
      ) : loadError ? (
        <div className="error-msg">{loadError}</div>
      ) : (
        <div className={`compare-grid${editOnly ? ' edit-only-grid' : ''}`}>
          {renderPane('left')}
          {!editOnly && (
          <>
          <div className="merge-gutter">
            <div className="merge-gutter-head" />
            <div className="merge-gutter-body" ref={midBoxRef} onScroll={syncScroll}>
              {viewRows.map((_, rowIdx) => {
                const h = hunkByStartRow.get(rowIdx)
                return (
                  <div key={rowIdx} className="merge-cell">
                    {h && (
                      <div className="merge-btns">
                        <button type="button" className="merge-btn" title={tr('applyToRightTitle')} aria-label={`apply-block-${rowIdx}-to-right`} onClick={() => applyMerge('right', h)}>
                          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" width="11" height="11"><path d="M6 3l5 5-5 5" /></svg>
                        </button>
                        <button type="button" className="merge-btn" title={tr('applyToLeftTitle')} aria-label={`apply-block-${rowIdx}-to-left`} onClick={() => applyMerge('left', h)}>
                          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" width="11" height="11"><path d="M10 3L5 8l5 5" /></svg>
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          {renderPane('right')}
          </>
          )}
        </div>
      )}
      <p className="settings-hint" style={{ marginTop: 10 }}>{editOnly ? tr('editEnvHint') : tr('compareHint')}</p>
      <div className="dialog-actions">
        <button type="button" className="btn-cancel" onClick={handleClose}>{tr('closeBtn')}</button>
      </div>
    </div>
    {confirmBox && (
      <ConfirmDialog
        title={confirmBox.title}
        message={confirmBox.message}
        detail={confirmBox.detail}
        confirmText={tr('discardConfirmBtn')}
        cancelText={tr('cancelBtn')}
        danger
        onConfirm={() => { const run = confirmBox.run; setConfirmBox(null); run() }}
        onCancel={() => setConfirmBox(null)}
      />
    )}
    </>
  )
}
