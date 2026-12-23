import React, { useEffect, useState } from 'react';
import { Button, Input, Modal, ModalBody, ModalHeader } from 'reactstrap';
import { formatStructuredRowsFrame, isValidAdvancedWindowFrame, parseStructuredRowsFrame } from '../utils/windowFrames';

type WindowFrameLabels = {
  edit: string;
  frame: string;
  startBound: string;
  chooseBound: string;
  unboundedPreceding: string;
  offsetPreceding: string;
  offset: string;
  currentRow: string;
  clear: string;
  editSql: string;
  advanced: string;
  invalid: string;
};

interface WindowFrameEditorProps {
  value: string;
  invalid: boolean;
  disabled: boolean;
  labels: WindowFrameLabels;
  onChange: (value: string, invalid: boolean) => void;
}

const WindowFrameEditor: React.FC<WindowFrameEditorProps> = ({ value, invalid: invalidProp, disabled, labels, onChange }) => {
  const structured = parseStructuredRowsFrame(value);
  const [isOpen, setIsOpen] = useState(false);
  const [advanced, setAdvanced] = useState(Boolean(value && !structured));
  const [start, setStart] = useState(structured?.offset ? 'OFFSET PRECEDING' : structured?.start || '');
  const [offset, setOffset] = useState(structured?.offset || '');
  const [sqlValue, setSqlValue] = useState(value);
  const [invalid, setInvalid] = useState(invalidProp);

  useEffect(() => {
    const parsed = parseStructuredRowsFrame(value);
    setAdvanced(Boolean(value && !parsed));
    setStart(parsed?.offset ? 'OFFSET PRECEDING' : parsed?.start || '');
    setOffset(parsed?.offset || '');
    setSqlValue(value);
    setInvalid(invalidProp);
  }, [value, invalidProp]);

  const applyStructured = (nextStart: string, nextOffset: string) => {
    setStart(/^\d+ PRECEDING$/i.test(nextStart) ? 'OFFSET PRECEDING' : nextStart);
    setOffset(nextOffset);
    const frame = formatStructuredRowsFrame(nextStart, nextOffset);
    const incomplete = nextStart === 'OFFSET PRECEDING' && !frame;
    setInvalid(incomplete);
    if (frame || !nextStart) onChange(frame, false);
    else onChange(value, true);
  };

  const displayValue = invalid ? labels.invalid : value || labels.frame;

  return (
    <>
      <Button type="button" size="sm" color={invalid ? 'warning' : 'light'} disabled={disabled} onClick={() => setIsOpen(true)}>
        {displayValue}
      </Button>
      <Modal isOpen={isOpen} toggle={() => setIsOpen(false)} size="lg">
        <ModalHeader toggle={() => setIsOpen(false)}>{labels.edit}</ModalHeader>
        <ModalBody>
          {advanced ? (
              <div>
                <div className="small text-muted mb-2">{labels.advanced}</div>
              <Input
                aria-label={labels.frame}
                disabled={disabled}
                value={sqlValue}
                onChange={(event) => setSqlValue(event.target.value)}
                onBlur={() => {
                  const frame = sqlValue.trim();
                  const invalidFrame = !isValidAdvancedWindowFrame(frame);
                  setInvalid(invalidFrame);
                  if (frame !== value || invalidFrame !== invalidProp) onChange(frame, invalidFrame);
                }}
              />
              {invalid && <div className="text-danger mt-1" role="alert">{labels.invalid}</div>}
              <Button
                type="button"
                size="sm"
                color="light"
                className="mt-2"
                disabled={disabled || !parseStructuredRowsFrame(sqlValue)}
                onClick={() => {
                  const parsed = parseStructuredRowsFrame(sqlValue);
                  if (!parsed) return;
                  setAdvanced(false);
                  applyStructured(parsed.start, parsed.offset);
                }}
              >
                {labels.edit}
              </Button>
            </div>
          ) : (
            <div>
              <label htmlFor="window-frame-start">{labels.startBound}</label>
              <Input
                id="window-frame-start"
                type="select"
                value={start === 'UNBOUNDED PRECEDING' ? start : start ? 'OFFSET PRECEDING' : ''}
                disabled={disabled}
                onChange={(event) => applyStructured(event.target.value, event.target.value === 'OFFSET PRECEDING' ? offset : '')}
              >
                <option value="">{labels.chooseBound}</option>
                <option value="UNBOUNDED PRECEDING">{labels.unboundedPreceding}</option>
                <option value="OFFSET PRECEDING">{labels.offsetPreceding}</option>
              </Input>
              {start === 'OFFSET PRECEDING' && (
                <div className="mt-2">
                  <label htmlFor="window-frame-offset">{labels.offset}</label>
                  <Input
                    id="window-frame-offset"
                    type="number"
                    min="1"
                    step="1"
                    value={offset}
                    disabled={disabled}
                    aria-invalid={invalid}
                    onChange={(event) => applyStructured(start, event.target.value)}
                  />
                </div>
              )}
              <div className="mt-2 small">{labels.currentRow}</div>
              {invalid && <div className="text-danger mt-1" role="alert">{labels.invalid}</div>}
              <div className="d-flex mt-3">
                <Button
                  type="button"
                  size="sm"
                  color="light"
                  disabled={disabled}
                  onClick={() => {
                    setStart('');
                    setOffset('');
                    setInvalid(false);
                    onChange('', false);
                  }}
                >
                  {labels.clear}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  color="light"
                  className="ml-2"
                  disabled={disabled}
                  onClick={() => setAdvanced(true)}
                >
                  {labels.editSql}
                </Button>
              </div>
            </div>
          )}
        </ModalBody>
      </Modal>
    </>
  );
};

export default WindowFrameEditor;
