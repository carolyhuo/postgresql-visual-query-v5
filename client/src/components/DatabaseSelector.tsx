import React, { useEffect, useState } from 'react';
import { Alert, Button, Input } from 'reactstrap';
import { Redirect } from 'react-router-dom';
import { connectToDatabase, fetchAvailableDatabases } from '../actions/databaseActions';
import { logout, getDatabaseVersion, getReservedKeywords } from '../actions/hostActions';
import { translations } from '../utils/translations';
import { useAppDispatch, useAppSelector } from '../hooks';

const DatabaseSelector: React.FC = () => {
  const dispatch = useAppDispatch();
  const [searchTerm, setSearchTerm] = useState<string>('');
  const availableDatabases = useAppSelector((state) => state.database.availableDatabases);
  const { psqlVersion, connected, connecting, error } = useAppSelector((state) => state.host);
  const language = useAppSelector((state) => state.settings.language);

  useEffect(() => {
    dispatch(fetchAvailableDatabases());
    dispatch(getDatabaseVersion());
    dispatch(getReservedKeywords());
  }, [dispatch]);

  const filteredDatabases = Array.isArray(availableDatabases)
    ? availableDatabases.filter((db: string) => db.toLowerCase().includes(searchTerm.toLowerCase()))
    : [];

  if (connected) {
    return <Redirect to="/query" />;
  }

  return (
    <div>
      <h1 className="mb-1">{translations[language.code].loginForm.availableDatabases}</h1>
      <div className="mb-4">{psqlVersion}</div>
      {error && <Alert color="danger">{error}</Alert>}
      <Button className="w-100 btn-danger mb-4" onClick={() => dispatch(logout())}>
        {translations[language.code].loginForm.logout}
      </Button>
      <Input
        type="text"
        placeholder={translations[language.code].loginForm.searchDatabases}
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        className="mb-3"
      />
      <div className="d-flex flex-column gap-3">
        {filteredDatabases.map((db: string, index: number) => (
          <Button key={index} onClick={() => dispatch(connectToDatabase(db))} disabled={connecting} className="mb-2">
            {db}
          </Button>
        ))}
      </div>
    </div>
  );
};

export default DatabaseSelector;
