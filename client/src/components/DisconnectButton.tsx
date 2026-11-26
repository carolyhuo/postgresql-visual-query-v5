import React, { useState } from 'react';
import { Alert, Button, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader } from 'reactstrap';
import { Redirect } from 'react-router-dom';
import { disconnect } from '../actions/hostActions';
import { translations } from '../utils/translations';
import { useAppDispatch, useAppSelector, useAppStore } from '../hooks';
import {
  captureWorkspace, defaultWorkspaceName, downloadWorkspace, getSavedWorkspaces, hasUnsavedWorkspace,
  saveWorkspace, WorkspaceBackup,
} from '../utils/workspaceBackup';

export const DisconnectButton: React.FC = () => {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const connected = useAppSelector((state) => state.host.connected);
  const language = useAppSelector((state) => state.settings.language);
  const label = translations[language.code].databaseSwitch;

  const [backup, setBackup] = useState<WorkspaceBackup | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [exported, setExported] = useState(false);

  const close = () => {
    setBackup(null);
    setError('');
    setExported(false);
  };

  const switchDatabase = () => {
    close();
    dispatch(disconnect());
  };

  const open = () => {
    const current = captureWorkspace(store.getState());
    if (!hasUnsavedWorkspace(current)) {
      switchDatabase();
      return;
    }
    setBackup(current);
    setName(defaultWorkspaceName(current.databaseInfo.database));
  };

  const save = () => {
    if (!backup) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(label.nameRequired);
      return;
    }
    try {
      if (getSavedWorkspaces().some((entry) => entry.database === backup.databaseInfo.database && entry.name === trimmed)) {
        setError(label.nameTaken);
        return;
      }
      saveWorkspace(backup, trimmed);
      switchDatabase();
    } catch {
      setError(label.saveFailed);
    }
  };

  const download = () => {
    if (!backup) return;
    try {
      downloadWorkspace(backup);
      setError('');
      setExported(true);
    } catch {
      setError(label.exportFailed);
      setExported(false);
    }
  };

  if (!connected) return <Redirect to="/" />;

  return (
    <>
      <Button size="lg" className="btn-block my-2 px-2 switch-db" color="black" onClick={open}>
        {translations[language.code].sideBar.disconnectB}
      </Button>
      <Modal isOpen={Boolean(backup)} toggle={close} labelledBy="database-switch-title">
        <ModalHeader id="database-switch-title" toggle={close}>{label.title}</ModalHeader>
        <ModalBody>
          <p>{label.unsaved}</p>
          {error && <Alert color="danger">{error}</Alert>}
          {exported ? (
            <Alert color="info">{label.exportStarted}</Alert>
          ) : (
            <FormGroup className="mb-0">
              <Label for="database-switch-backup-name">{label.saveName}</Label>
              <Input id="database-switch-backup-name" value={name} onChange={(event) => setName(event.target.value)} />
            </FormGroup>
          )}
        </ModalBody>
        <ModalFooter>
          <Button color="secondary" onClick={close}>{label.cancel}</Button>
          {exported ? (
            <>
              <Button color="secondary" outline onClick={download}>{label.export}</Button>
              <Button color="primary" onClick={switchDatabase}>{label.continueSwitch}</Button>
            </>
          ) : (
            <>
              <Button color="danger" outline onClick={switchDatabase}>{label.discard}</Button>
              <Button color="secondary" outline onClick={download}>{label.export}</Button>
              <Button color="primary" onClick={save}>{label.save}</Button>
            </>
          )}
        </ModalFooter>
      </Modal>
    </>
  );
};

export default DisconnectButton;
