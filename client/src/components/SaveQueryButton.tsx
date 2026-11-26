import React, { useState } from 'react';
import { Button, Modal, ModalHeader, ModalBody, ModalFooter, FormGroup, Label, Input, Alert } from 'reactstrap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { translations } from '../utils/translations';
import { useAppSelector, useAppStore } from '../hooks';
import { captureWorkspace, defaultWorkspaceName, getSavedWorkspaces, saveWorkspace } from '../utils/workspaceBackup';

interface SaveQueryButtonProps {
  className?: string;
}

export const SaveQueryButton: React.FC<SaveQueryButtonProps> = ({ className }) => {
  const store = useAppStore();
  const language = useAppSelector((state) => state.settings.language);
  const { database, connected } = useAppSelector((state) => state.host);
  const { saveQuery: text, databaseSwitch } = translations[language.code];
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [overwrite, setOverwrite] = useState<string | undefined>();
  const [error, setError] = useState('');

  const show = () => {
    setName(defaultWorkspaceName(database));
    setOverwrite(undefined);
    setError('');
    setOpen(true);
  };

  const close = () => setOpen(false);
  const save = (confirmed: boolean) => {
    if (!name.trim()) {
      setError(databaseSwitch.nameRequired);
      return;
    }
    try {
      const existing = confirmed ? overwrite : getSavedWorkspaces()
        .find((item) => item.name === name.trim() && item.database === database)?.key;
      if (existing && !confirmed) {
        setOverwrite(existing);
        setError('');
        return;
      }
      saveWorkspace(captureWorkspace(store.getState()), name.trim(), existing);
      close();
    } catch {
      setError(databaseSwitch.saveFailed);
    }
  };

  return (
    <>
      <Button
        size="sm"
        className={'query-button mr-2 ' + (className || '') + ' query-action-button'}
        onClick={show}
        title={text.buttonTitle}
        disabled={!connected || !database}
      >
        <FontAwesomeIcon icon="save" className="mr-1" />
        {text.buttonText}
      </Button>
      <Modal isOpen={open} toggle={close}>
        <ModalHeader toggle={close}>{text.buttonTitle}</ModalHeader>
        <ModalBody>
          {error && <Alert color="danger">{error}</Alert>}
          {overwrite ? (
            <Alert color="warning">{databaseSwitch.overwrite.replace('{name}', name.trim())}</Alert>
          ) : (
            <FormGroup>
              <Label for="queryName">{databaseSwitch.saveName}</Label>
              <Input id="queryName" value={name} onChange={(event) => setName(event.target.value)} />
            </FormGroup>
          )}
        </ModalBody>
        <ModalFooter>
          {overwrite ? (
            <>
              <Button color="secondary" onClick={() => setOverwrite(undefined)}>{databaseSwitch.cancel}</Button>
              <Button color="danger" onClick={() => save(true)}>{databaseSwitch.overwriteButton}</Button>
            </>
          ) : (
            <>
              <Button color="secondary" onClick={close}>{databaseSwitch.cancel}</Button>
              <Button color="primary" onClick={() => save(false)}>{databaseSwitch.saveButton}</Button>
            </>
          )}
        </ModalFooter>
      </Modal>
    </>
  );
};

export default SaveQueryButton;
