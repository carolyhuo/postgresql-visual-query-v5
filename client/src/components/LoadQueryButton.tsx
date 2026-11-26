import React, { useState, useEffect } from 'react';
import { Button, Modal, ModalHeader, ModalBody, ModalFooter, Table, Alert, FormGroup, Label, Input } from 'reactstrap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { translations } from '../utils/translations';
import { useAppDispatch, useAppSelector, useAppStore } from '../hooks';
import { restoreQueryWorkspace } from '../actions/queriesActions';
import { closeAllTableViews } from '../actions/tableViewActions';
import {
  getSavedWorkspace, getSavedWorkspaces, readWorkspaceFile, restoreWorkspaceFlows, SavedWorkspaceInfo, WorkspaceBackup,
} from '../utils/workspaceBackup';

type SelectedWorkspace = { name: string } & ({ key: string } | { backup: WorkspaceBackup });

interface LoadQueryButtonProps {
  className?: string;
}

export const LoadQueryButton: React.FC<LoadQueryButtonProps> = ({ className }) => {
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState<boolean>(false);
  const [selectedQuery, setSelectedQuery] = useState<SelectedWorkspace | null>(null);
  const [savedQueries, setSavedQueries] = useState<SavedWorkspaceInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showAllDatabases, setShowAllDatabases] = useState<boolean>(false);

  const dispatch = useAppDispatch();
  const store = useAppStore();
  const language = useAppSelector((state) => state.settings.language);
  const hostInfo = useAppSelector((state) => state.host);

  // Load saved queries when modal is opened
  useEffect(() => {
    if (modalOpen) {
      loadSavedQueries();
    }
  }, [modalOpen, showAllDatabases]);

  const loadSavedQueries = () => {
    try {
      const queries = getSavedWorkspaces();

      // Filter queries by current database if not showing all
      const filteredQueries = showAllDatabases
        ? queries
        : queries.filter((q: SavedWorkspaceInfo) => q.database === hostInfo.database);

      setSavedQueries(
        filteredQueries.sort(
          (a: SavedWorkspaceInfo, b: SavedWorkspaceInfo) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        ),
      );
      setError(null);
    } catch (err) {
      setError(translations[language.code].loadQuery.errorLoading);
      setSavedQueries([]);
    }
  };

  const toggleModal = () => {
    setModalOpen(!modalOpen);
  };

  const toggleConfirmModal = () => {
    setConfirmModalOpen(!confirmModalOpen);
  };

  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      return date.toLocaleString();
    } catch (err) {
      return dateString;
    }
  };

  const confirmLoadQuery = (key: string, name: string) => {
    setSelectedQuery({ key, name });
    setConfirmModalOpen(true);
  };

  const handleLoadQuery = () => {
    if (!selectedQuery) return;
    const text = translations[language.code].loadQuery;
    try {
      const backup = 'backup' in selectedQuery ? selectedQuery.backup : getSavedWorkspace(selectedQuery.key);
      if (!backup) throw new Error('Saved workspace is missing.');
      if (backup.databaseInfo.database !== hostInfo.database) {
        setError(text.warningDifferentDatabase.replace('{0}', backup.databaseInfo.database).replace('{1}', hostInfo.database));
        setConfirmModalOpen(false);
        return;
      }
      restoreWorkspaceFlows(backup, store.getState());
      dispatch(restoreQueryWorkspace(backup.activeQuery, backup.allQueries));
      dispatch(closeAllTableViews());
      setConfirmModalOpen(false);
      setModalOpen(false);
    } catch {
      setConfirmModalOpen(false);
      setError(text.errorLoading);
    }
  };

  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const backup = await readWorkspaceFile(file);
      setError(null);
      setSelectedQuery({ name: file.name, backup });
      setConfirmModalOpen(true);
    } catch {
      setError(translations[language.code].loadQuery.errorLoading);
    }
  };

  const handleDeleteQuery = (key: string, name: string) => {
    const confirmMessage = translations[language.code].loadQuery.deleteConfirm.replace('{0}', name);

    if (window.confirm(confirmMessage)) {
      try {
        // Remove from saved queries list
        const updatedQueries = savedQueries.filter((q) => q.key !== key);

        // Update the full saved queries list
        const allSavedQueries = getSavedWorkspaces();
        const updatedAllQueries = allSavedQueries.filter((q: SavedWorkspaceInfo) => q.key !== key);
        localStorage.setItem('savedQueries', JSON.stringify(updatedAllQueries));

        // Remove the individual query data
        localStorage.removeItem(`query-${key}`);

        // Update the state
        setSavedQueries(updatedQueries);
      } catch (err) {
        setError(translations[language.code].loadQuery.errorDeleting);
      }
    }
  };

  const toggleShowAllDatabases = () => {
    setShowAllDatabases(!showAllDatabases);
  };

  return (
    <>
      <Button
        // color="primary"
        size="sm"
        className={`query-button mr-2 ${className || ''} query-action-button`}
        onClick={toggleModal}
        title={translations[language.code].loadQuery.buttonTitle}
        disabled={!hostInfo.connected || !hostInfo.database}
      >
        <FontAwesomeIcon icon="folder-open" className="mr-1" />
        {translations[language.code].loadQuery.buttonText}
      </Button>

      {/* Main Modal with Saved Queries List */}
      <Modal isOpen={modalOpen} toggle={toggleModal} size="lg">
        <ModalHeader toggle={toggleModal}>{translations[language.code].loadQuery.modalTitle}</ModalHeader>
        <ModalBody>
          {error && <Alert color="danger">{error}</Alert>}

          <FormGroup check className="mb-3">
            <Label check>
              <Input type="checkbox" checked={showAllDatabases} onChange={toggleShowAllDatabases} />
              {translations[language.code].loadQuery.showAllDatabases.replace('{0}', hostInfo.database)}
            </Label>
          </FormGroup>

          <FormGroup>
            <Label for="workspace-import-file">{translations[language.code].databaseSwitch.importFile}</Label>
            <Input id="workspace-import-file" type="file" accept=".json,application/json" onChange={importFile} />
          </FormGroup>

          {savedQueries.length === 0 ? (
            <Alert color="info">
              {showAllDatabases
                ? translations[language.code].loadQuery.noSavedQueriesAny
                : translations[language.code].loadQuery.noSavedQueries.replace('{0}', hostInfo.database)}
            </Alert>
          ) : (
            <Table responsive striped hover>
              <thead>
                <tr>
                  <th>{translations[language.code].loadQuery.columnName}</th>
                  <th>{translations[language.code].loadQuery.columnType}</th>
                  <th>{translations[language.code].loadQuery.columnDatabase}</th>
                  <th>{translations[language.code].loadQuery.columnDateSaved}</th>
                  <th>{translations[language.code].loadQuery.columnActions}</th>
                </tr>
              </thead>
              <tbody>
                {savedQueries.map((query) => (
                  <tr key={query.key} className={query.database !== hostInfo.database ? 'bg-light text-muted' : ''}>
                    <td>{query.name}</td>
                    <td>{query.type}</td>
                    <td>
                      {query.database === hostInfo.database ? (
                        <span className="text-success">{query.database}</span>
                      ) : (
                        <span className="text-danger">{query.database}</span>
                      )}
                    </td>
                    <td>{formatDate(query.timestamp)}</td>

                    <td>
                      <Button
                        color="success"
                        size="sm"
                        className="mr-2"
                        onClick={() => confirmLoadQuery(query.key, query.name)}
                        disabled={query.database !== hostInfo.database}
                      >
                        <FontAwesomeIcon icon="file-import" className="mr-1" />
                        {translations[language.code].loadQuery.loadButton}
                      </Button>
                      <Button color="danger" size="sm" onClick={() => handleDeleteQuery(query.key, query.name)}>
                        <FontAwesomeIcon icon="trash-alt" className="mr-1" />
                        {translations[language.code].loadQuery.deleteButton}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </ModalBody>
      </Modal>

      {/* Confirmation Modal */}
      <Modal isOpen={confirmModalOpen} toggle={toggleConfirmModal}>
        <ModalHeader toggle={toggleConfirmModal}>{translations[language.code].loadQuery.confirmLoadTitle}</ModalHeader>
        <ModalBody>
          <Alert color="warning">
            <strong>{translations[language.code].loadQuery.warningHeader}</strong>{' '}
            {translations[language.code].loadQuery.confirmLoadMessage.replace('{0}', selectedQuery?.name || '')}
          </Alert>
        </ModalBody>
        <ModalFooter>
          <Button color="secondary" onClick={toggleConfirmModal}>
            {translations[language.code].loadQuery.cancelButton}
          </Button>
          <Button color="primary" onClick={handleLoadQuery}>
            {translations[language.code].loadQuery.loadButton}
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
};

export default LoadQueryButton;
