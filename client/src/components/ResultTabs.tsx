import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Col, Container, Nav, NavItem, NavLink, Row, TabContent, TabPane } from 'reactstrap';
import ResultTable from './ResultTable';
import { useAppSelector } from '../hooks';
import { translations } from '../utils/translations';
import ResultSQL from './ResultSQL';
import { withTabSwitcher } from '../hocs/withTabSwitcher';
import QueryButton from './QueryButton';
import DownloadSQLButton from './DownloadSQLButton';
import DownloadCSVButton from './DownloadCSVButton';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faSyncAlt } from '@fortawesome/free-solid-svg-icons';

type PreviewWorkflowProps = {
  previewRequestId: number;
  onReturnToEditor: () => void;
  onApplySql: () => void;
  applySqlFeedback: { type: 'success' | 'danger'; message: string } | null;
};

// Props that come from the HOC
type TabSwitcherProps = {
  activeTab: string;
  toggle: (tabId: string) => void;
};

// Combined props type
type ResultTabsProps = PreviewWorkflowProps & TabSwitcherProps;

export const ResultTabs: React.FC<ResultTabsProps> = ({
  activeTab,
  toggle,
  previewRequestId,
  onReturnToEditor,
  onApplySql,
  applySqlFeedback,
}) => {
  const { language, result, query } = useAppSelector((state) => ({
    language: state.settings.language,
    result: state.query.result,
    query: state.query,
  }));

  const [isFloating, setIsFloating] = useState(false);
  const [hasPreviewRequest, setHasPreviewRequest] = useState(false);
  const resultsPanelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  const isCtePreview = Boolean(result?.isCtePreview);
  const resultTitle = isCtePreview
    ? `${translations[language.code].queryBuilder.ctePreviewResult} · ${result?.rowCount || 0} ${
        result?.rowCount === 1
          ? translations[language.code].queryBuilder.rowSingular
          : translations[language.code].queryBuilder.rowPlural
      }`
    : `${translations[language.code].queryBuilder.resultH}${result ? ` (${result.rowCount || 0})` : ''}`;

  useEffect(() => {
    if (previewRequestId === 0) {
      return;
    }
    setHasPreviewRequest(true);
    setIsFloating(false);
    toggleRef.current('2');
    const frameId = window.requestAnimationFrame(() => {
      resultsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [previewRequestId]);

  const handleTabSwitch = (tabId: string) => {
    if (tabId === '2') {
      setIsFloating(false);
    }
    toggle(tabId);
  };

  const handleFloatToggle = (floating: boolean) => {
    setIsFloating(floating);
  };

  return (
    <div ref={resultsPanelRef}>
      <div className="d-flex align-items-center flex-wrap mb-2">
        <DownloadSQLButton />
        <DownloadCSVButton />
        <Button
          type="button"
          color="primary"
          outline
          aria-label={translations[language.code].queryBuilder.applySqlToCanvas}
          title={translations[language.code].queryBuilder.applyToCanvasTooltip}
          onClick={onApplySql}
        >
          <FontAwesomeIcon icon={faSyncAlt} className="mr-2" />
          {translations[language.code].queryBuilder.applySqlToCanvas}
        </Button>
        {applySqlFeedback && (
          <Alert color={applySqlFeedback.type} className="mb-0 ml-2 py-2" role="status">
            {applySqlFeedback.message}
          </Alert>
        )}
      </div>
      <div className="d-flex align-items-center justify-content-between flex-wrap mb-2">
        <Nav tabs>
          <NavItem>
            <NavLink
              className={`${activeTab === '1' ? 'active' : ''}`}
              onClick={() => {
                handleTabSwitch('1');
              }}
            >
              SQL
            </NavLink>
          </NavItem>
          <NavItem>
            <NavLink
              className={`${activeTab === '2' ? 'active' : ''} ${query.error ? 'text-danger' : ''}`}
              onClick={() => {
                handleTabSwitch('2');
              }}
            >
              {resultTitle}
            </NavLink>
          </NavItem>
        </Nav>
        <QueryButton />
      </div>
      <TabContent activeTab={activeTab}>
        <TabPane tabId="1">
          <Container fluid>
            <Row>
              <Col sm="12" className="p-1 h-auto">
                <ResultSQL
                  isFloating={isFloating}
                  onFloatToggle={handleFloatToggle}
                  isActive={activeTab === '1'}
                />
              </Col>
            </Row>
          </Container>
        </TabPane>
        <TabPane tabId="2">
          <Container fluid>
            <Row>
              <Col sm="12" className="p-1">
                <ResultTable
                  showReturnToEditor={hasPreviewRequest}
                  onReturnToEditor={onReturnToEditor}
                />
              </Col>
            </Row>
          </Container>
        </TabPane>
      </TabContent>
    </div>
  );
};

export default withTabSwitcher(ResultTabs);
