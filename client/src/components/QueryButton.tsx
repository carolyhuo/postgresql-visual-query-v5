import React from 'react';
import { Button } from 'reactstrap';
import { query, updateValidity } from '../actions/queryActions';
import { translations } from '../utils/translations';
import { validateSql } from '../utils/validateQuery';
import { hasIncompleteVisualWindowFrame, hasWindowFrame } from '../utils/windowFrames';
import { useAppDispatch, useAppSelector } from '../hooks';

export const QueryButton: React.FC = () => {
  const dispatch = useAppDispatch();
  const queryState = useAppSelector((state) => state.query);
  const sql = queryState.sqlDraft ?? queryState.sql;
  const language = useAppSelector((state) => state.settings.language);
  const querying = queryState.querying;
  const isCteTab = Boolean(queryState.activeTab && queryState.activeTab !== 'main');
  const database = useAppSelector((state) => state.host.database);

  const handleOnClick = () => {
    const ownCtes = Boolean(queryState.ctes?.length);
    const expectedType = queryState.queryType === 'UPDATE' ? 'update' : 'select';
    const invalidVisualFrame = !queryState.sqlDraft && hasIncompleteVisualWindowFrame(queryState);
    const requiresSqlParse = ownCtes || (!queryState.sqlDraft && hasWindowFrame(queryState));
    const isValid = !queryState.cteDependencyError && !invalidVisualFrame &&
      validateSql(sql, requiresSqlParse ? expectedType : undefined);
    const validationError = queryState.cteDependencyError || (invalidVisualFrame
      ? translations[language.code].queryBuilder.incompleteWindowFrame
      : undefined);

    dispatch(updateValidity(isValid, validationError));

    if (isValid) {
      dispatch(
        query({
          database,
          sql,
        }),
      );
    }
  };

  if (isCteTab) {
    return null;
  }

  return (
    <Button type="button" size="lg" color="primary" className="mr-2" onClick={handleOnClick} disabled={querying}>
      {querying ? (
        <div className="d-flex align-items-center justify-content-center">
          <div className="mr-2">{translations[language.code].queryBuilder.querying}</div>
          <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
        </div>
      ) : (
        translations[language.code].queryBuilder.queryB
      )}
    </Button>
  );
};

export default QueryButton;
