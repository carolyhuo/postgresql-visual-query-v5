import React, { useEffect, useState } from 'react';
import { Button, Input, Modal, ModalBody, ModalHeader } from 'reactstrap';
import { formatWindowOrderBy, parseWindowOrderBy, WindowOrderKey } from '../utils/windowOrderBy';

type WindowOrderLabels = {
  add: string;
  expression: string;
  direction: string;
  nulls: string;
  defaultNulls: string;
  nullsFirst: string;
  nullsLast: string;
  moveUp: string;
  moveDown: string;
  remove: string;
  editSql: string;
  useControls: string;
  edit: string;
};

interface WindowOrderByEditorProps {
  value: string;
  disabled: boolean;
  labels: WindowOrderLabels;
  onChange: (value: string) => void;
}

const WindowOrderByEditor: React.FC<WindowOrderByEditorProps> = ({ value, disabled, labels, onChange }) => {
  const [keys, setKeys] = useState<WindowOrderKey[]>(parseWindowOrderBy(value) || []);
  const [sqlMode, setSqlMode] = useState(parseWindowOrderBy(value) === null);
  const [sqlValue, setSqlValue] = useState(value);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const parsed = parseWindowOrderBy(value);
    setKeys(parsed || []);
    setSqlValue(value);
    setSqlMode(parsed === null);
  }, [value]);

  const commit = (nextKeys: WindowOrderKey[]) => {
    setKeys(nextKeys);
    if (nextKeys.some((key) => !key.expression.trim())) return;
    const formatted = formatWindowOrderBy(nextKeys);
    onChange(formatted);
  };

  const updateKey = (index: number, update: Partial<WindowOrderKey>) => {
    const next = keys.map((key, current) => current === index ? { ...key, ...update } : key);
    commit(next);
  };

  const moveKey = (index: number, direction: -1 | 1) => {
    const destination = index + direction;
    if (destination < 0 || destination >= keys.length) return;
    const next = [...keys];
    [next[index], next[destination]] = [next[destination], next[index]];
    commit(next);
  };

  return (
    <>
      <Button type="button" size="sm" color="light" disabled={disabled} onClick={() => setIsOpen(true)}>
        {labels.edit} ({keys.length || (sqlMode && value ? 1 : 0)})
      </Button>
      <Modal isOpen={isOpen} toggle={() => setIsOpen(false)} size="lg">
        <ModalHeader toggle={() => setIsOpen(false)}>{labels.edit}</ModalHeader>
        <ModalBody>
          {sqlMode ? (
            <div className="d-flex align-items-start">
              <Input
                aria-label={labels.expression}
                disabled={disabled}
                value={sqlValue}
                onChange={(event) => setSqlValue(event.target.value)}
                onBlur={() => {
                  if (sqlValue.trim() !== value) onChange(sqlValue.trim());
                }}
              />
              <Button
                type="button"
                size="sm"
                color="light"
                className="ml-1"
                disabled={disabled || parseWindowOrderBy(sqlValue) === null}
                aria-label={labels.useControls}
                title={labels.useControls}
                onClick={() => {
                  const parsed = parseWindowOrderBy(sqlValue);
                  if (parsed) {
                    setKeys(parsed);
                    setSqlMode(false);
                    onChange(formatWindowOrderBy(parsed));
                  }
                }}
              >
                {labels.useControls}
              </Button>
            </div>
          ) : (
            <div>
              {keys.map((key, index) => (
                <div className="mb-2" key={index}>
                  <Input
                    aria-label={`${labels.expression} ${index + 1}`}
                    disabled={disabled}
                    value={key.expression}
                    onChange={(event) => updateKey(index, { expression: event.target.value })}
                  />
                  <div className="d-flex align-items-center mt-1">
                    <Input
                      type="select"
                      aria-label={`${labels.direction} ${index + 1}`}
                      style={{ minWidth: 0, width: '80px' }}
                      disabled={disabled}
                      value={key.direction}
                      onChange={(event) => updateKey(index, { direction: event.target.value as WindowOrderKey['direction'] })}
                    >
                      <option value="ASC">ASC</option>
                      <option value="DESC">DESC</option>
                    </Input>
                    <Input
                      type="select"
                      aria-label={`${labels.nulls} ${index + 1}`}
                      className="ml-1"
                      style={{ minWidth: 0, width: '150px' }}
                      disabled={disabled}
                      value={key.nulls}
                      onChange={(event) => updateKey(index, { nulls: event.target.value as WindowOrderKey['nulls'] })}
                    >
                      <option value="">{labels.defaultNulls}</option>
                      <option value="FIRST">{labels.nullsFirst}</option>
                      <option value="LAST">{labels.nullsLast}</option>
                    </Input>
                    <Button
                      type="button"
                      size="sm"
                      color="light"
                      className="ml-1"
                      disabled={disabled || index === 0}
                      aria-label={`${labels.moveUp} ${index + 1}`}
                      onClick={() => moveKey(index, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      color="light"
                      className="ml-1"
                      disabled={disabled || index === keys.length - 1}
                      aria-label={`${labels.moveDown} ${index + 1}`}
                      onClick={() => moveKey(index, 1)}
                    >
                      ↓
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      color="light"
                      className="ml-1"
                      disabled={disabled}
                      aria-label={`${labels.remove} ${index + 1}`}
                      onClick={() => commit(keys.filter((_, current) => current !== index))}
                    >
                      ×
                    </Button>
                  </div>
                </div>
              ))}
              <div className="d-flex">
                <Button
                  type="button"
                  size="sm"
                  color="light"
                  disabled={disabled}
                  aria-label={labels.add}
                  onClick={() => commit([...keys, { expression: '', direction: 'ASC', nulls: '' }])}
                >
                  + {labels.add}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  color="light"
                  className="ml-1"
                  disabled={disabled}
                  aria-label={labels.editSql}
                  title={labels.editSql}
                  onClick={() => setSqlMode(true)}
                >
                  SQL
                </Button>
              </div>
            </div>
          )}
        </ModalBody>
      </Modal>
    </>
  );

};

export default WindowOrderByEditor;
