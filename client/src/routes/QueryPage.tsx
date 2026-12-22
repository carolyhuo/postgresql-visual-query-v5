import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Col, Container, Row } from 'reactstrap';
import { Scrollbars } from 'react-custom-scrollbars-2';
import { translations } from '../utils/translations';
import QueryTable from '../components/QueryTable';
import QueryTabs from '../components/QueryTabs';
import QueryCteTabs from '../components/QueryCteTabs';
import DownloadSQLButton from '../components/DownloadSQLButton';
import DownloadCSVButton from '../components/DownloadCSVButton';
import ResultTabs from '../components/ResultTabs';
import LanguageSwitcher from '../components/LanguageSwitcher';
import DisconnectButton from '../components/DisconnectButton';
import SchemaSelector from '../components/SchemaSelector';
import SearchBar from '../components/SearchBar';
import DatabaseViewer from '../components/DatabaseViewer';
import NavBar from '../components/NavBar';
import TableView from '../components/TableView';
import { useAppDispatch, useAppSelector } from '../hooks';
import { JoinType, QueryTableType } from '../types/queryTypes';
import {
  addJoin,
  addCteToMainQuery,
  addTable,
  executeCtePreview,
  setActiveQuery,
  setActiveTab,
  updateActiveCteFromCanvas,
  UPDATE_TABLE_POSITIONS,
  updateJoin,
} from '../actions/queryActions';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import '../styles/grid-layout.css';
import '../styles/reactflow.css';
import _ from 'lodash';
import {
  addEdge,
  applyNodeChanges,
  Background,
  Connection,
  Controls,
  Edge as ReactFlowEdge,
  EdgeTypes as ReactFlowEdgeTypes,
  MarkerType,
  MiniMap,
  Node,
  NodeChange,
  NodeTypes as ReactFlowNodeTypes,
  OnMove,
  Panel,
  ReactFlow,
  ReactFlowInstance,
  ReactFlowProvider,
  useNodes,
  useEdgesState,
  useNodesState,
  useUpdateNodeInternals,
  Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

// Custom Node and Edge components
import TableNode from '../components/TableNode';
// @ts-ignore - component will be created later
import JoinEdge from '../components/JoinEdge';
import { logout } from '../actions/hostActions';
import { createCteTable, CTE_DRAG_DATA_TYPE, recursiveCteReference, visibleCtes } from '../utils/cteTableUtils';
import { prepareCanvasImport } from '../utils/prepareCanvasImport';
import { normalizeSqlForCanvas } from '../utils/sqlToCanvas';
import { splitSqlStatements } from '../utils/sqlTokens';
import { importQueryWorkspaces } from '../actions/queriesActions';
import { renderRecursiveCteClauses } from '../utils/queryBuilder';

export const SideBar: React.FC = () => {
  const dispatch = useAppDispatch();
  const language = useAppSelector((state) => state.settings.language);
  const dbName = useAppSelector((state) => state.host.database);
  return (
    <div className="d-flex flex-column w-100">
      <div className="">
        <LanguageSwitcher />
        <DisconnectButton />
        <Button className="w-100 mb-4 switch-db" color={'black'} onClick={() => dispatch(logout())}>
          {translations[language.code].loginForm.logout}
        </Button>
      </div>
      <SchemaSelector />
      <SearchBar />
      <h5 className="mt-2">
        {translations[language.code].sideBar.database}: {dbName}
      </h5>
      <h5 className="mt-2">{translations[language.code].sideBar.tablesH}</h5>
      <div className="d-flex flex-fill">
        <DatabaseViewer />
      </div>
    </div>
  );
};

interface TableTypeWrapperProps {
  index: number;
  children: React.ReactNode;
}

export const TableTypeWrapper: React.FC<TableTypeWrapperProps> = ({ index, children }) => (
  <div className="d-inline-flex">
    <div className={`d-flex flex-column m-2 border ${index === 0 ? 'border-success' : 'border-danger'}`}>
      <h6 className={`text-center ${index === 0 ? 'text-success' : 'text-danger'}`}>
        {index === 0 ? 'MAIN TABLE' : 'JOIN'}
      </h6>
      {children}
    </div>
  </div>
);

interface QueryBuilderProps {
  tables: QueryTableType[];
  queryValid: boolean;
  queryType: string;
  codeVisible: boolean;
  onCodeShortcut: () => void;
  onCtePreviewStart: () => void;
  onReturnToEditor: () => void;
}

// Define viewport interface
interface SavedFlowState {
  nodes: QueryFlowNode[];
  viewport: Viewport;
}

type QueryFlowNode = Node<{ table: QueryTableType; index: number; isDraggable: boolean }>;
type CanvasLayout = 'compact' | 'expanded' | 'hidden';

const CanvasNodeLayoutSync: React.FC<{ layout: CanvasLayout }> = ({ layout }) => {
  const nodes = useNodes();
  const updateNodeInternals = useUpdateNodeInternals();
  const nodeIds = nodes.map((node) => node.id).join(',');

  useEffect(() => {
    let frameId: number | null = null;
    const timeoutId = window.setTimeout(() => {
      frameId = window.requestAnimationFrame(() => {
        nodeIds.split(',').filter(Boolean).forEach(updateNodeInternals);
      });
    }, 260);

    return () => {
      window.clearTimeout(timeoutId);
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [layout, nodeIds, updateNodeInternals]);

  return null;
};

const getFlowNodeId = (queryId: number, activeTab: string, tableId: number): string =>
  `query-${queryId}-${encodeURIComponent(activeTab)}-table-${tableId}`;

const getRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;

const getParserErrorLocation = (error: unknown): { line: number; column: number } | null => {
  const start = getRecord(getRecord(getRecord(error)?.location)?.start);
  const line = start?.line;
  const column = start?.column;
  return typeof line === 'number' && Number.isInteger(line) &&
    typeof column === 'number' && Number.isInteger(column) && line > 0 && column > 0
    ? { line: Number(line), column: Number(column) }
    : null;
};

const isFlowDiagnosticsEnabled = () => window.sessionStorage.getItem('debugFlowPositions') === '1';

export const QueryBuilder: React.FC<QueryBuilderProps> = ({
  tables,
  queryValid,
  queryType,
  codeVisible,
  onCodeShortcut,
  onCtePreviewStart,
  onReturnToEditor,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const dispatch = useAppDispatch();
  const [canvasLayout, setCanvasLayout] = useState<CanvasLayout>('expanded');
  const previousVisibleCanvasLayout = useRef<'compact' | 'expanded'>('expanded');
  const reactFlowInstance = useRef<ReactFlowInstance<QueryFlowNode, ReactFlowEdge> | null>(null);
  const pendingMainCteFocus = useRef<number | null>(null);
  const hasInitialMainFit = useRef(false);
  const pendingDimensionChanges = useRef<NodeChange<QueryFlowNode>[]>([]);
  const dimensionUpdateFrame = useRef<number | null>(null);
  const pendingFitFrames = useRef<number[]>([]);
  const language = useAppSelector((state) => state.settings.language);

  // Get joins data from redux state
  const joins = useAppSelector((state) => state.query.joins);
  const query = useAppSelector((state) => state.query);
  const activeWorkspaceId = query.activeTab || 'main';
  const activeCte = query.ctes?.find((cte) => cte.id === activeWorkspaceId);
  const mainTables = activeWorkspaceId === 'main' ? query.tables : query.mainQueryBackup?.tables || [];
  const activeCteTable = activeCte
    ? mainTables.find((table) => table.table_type === 'CTE' && table.table_name === activeCte.name)
    : undefined;
  const sql = query.sqlDraft ?? query.sql;
  const queries = useAppSelector((state) => state.queries);
  const databaseMetadata = useAppSelector((state) => state.database);
  const [applySqlFeedback, setApplySqlFeedback] = useState<{ type: 'success' | 'danger'; message: string } | null>(
    null,
  );
  const [cteAddedFeedback, setCteAddedFeedback] = useState<string | null>(null);
  useEffect(() => {
    if (applySqlFeedback?.type !== 'success') {
      return undefined;
    }
    const timeoutId = window.setTimeout(() => setApplySqlFeedback(null), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [applySqlFeedback]);
  useEffect(() => {
    if (!cteAddedFeedback) return undefined;
    const timeoutId = window.setTimeout(() => setCteAddedFeedback(null), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [cteAddedFeedback]);
  const flowStateKey = `flow-state-${query.id}-${query.activeTab || 'main'}`;
  const legacyFlowStateKey = `flow-state-${query.id}`;

  useEffect(
    () => () => {
      pendingFitFrames.current.forEach((frameId) => window.cancelAnimationFrame(frameId));
      pendingFitFrames.current = [];
    },
    [activeWorkspaceId, query.id],
  );

  // Track active edge ID
  const [activeEdgeId, setActiveEdgeId] = useState<string | null>(null);
  const [previewRequestId, setPreviewRequestId] = useState(0);
  // Container dimensions
  const [containerWidth] = useState(1200);

  // Default viewport
  const defaultViewport = { x: 0, y: 0, zoom: 0.6 };

  const [nodes, setNodes] = useNodesState<QueryFlowNode>([]);
  // @ts-ignore - bypass TypeScript errors for edge state
  const [edges, setEdges, onEdgesChange] = useEdgesState<ReactFlowEdge>([]);

  // Define node types and edge types
  const nodeTypes = { tableNode: TableNode } as ReactFlowNodeTypes;
  const edgeTypes = { joinEdge: JoinEdge } as ReactFlowEdgeTypes;

  useEffect(() => {
    if (activeWorkspaceId !== 'main' || pendingMainCteFocus.current === null) {
      return undefined;
    }
    const tableId = pendingMainCteFocus.current;
    pendingMainCteFocus.current = null;
    const frameId = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const nodeId = getFlowNodeId(query.id, 'main', tableId);
        const node = reactFlowInstance.current?.getNode(nodeId);
        if (node) {
          reactFlowInstance.current?.fitView({
            nodes: [node],
            padding: 0.4,
            duration: 300,
          });
        }
      });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [activeWorkspaceId, query.id, tables]);

  // Grid configuration for positioning nodes
  const gridConfig = {
    defaultHeight: 300,
    defaultWidth: 250,
    verticalSpacing: 200,
    horizontalSpacing: 300,
  };

  const setVisibleCanvasLayout = (layout: 'compact' | 'expanded') => {
    previousVisibleCanvasLayout.current = layout;
    setCanvasLayout(layout);
  };

  const fitCanvasToView = () => {
    let firstFrameId = 0;
    firstFrameId = window.requestAnimationFrame(() => {
      pendingFitFrames.current = pendingFitFrames.current.filter((frameId) => frameId !== firstFrameId);
      let secondFrameId = 0;
      secondFrameId = window.requestAnimationFrame(() => {
        pendingFitFrames.current = pendingFitFrames.current.filter((frameId) => frameId !== secondFrameId);
        reactFlowInstance.current?.fitView({ padding: 0.2, duration: 300 });
      });
      pendingFitFrames.current.push(secondFrameId);
    });
    pendingFitFrames.current.push(firstFrameId);
  };

  const handleApplySqlToCanvas = () => {
    let canMapParserLocation = false;
    try {
      const activeTab = query.activeTab || 'main';
      const activeCte =
        activeTab === 'main'
          ? undefined
          : query.ctes?.find((cte) => cte.id === activeTab || cte.name === activeTab);
      if (activeTab !== 'main' && !activeCte) {
        throw new Error(`Unable to find active CTE "${activeTab}".`);
      }
      const cleanSlateQuery = {
        ...query,
        id: activeCte?.query?.id ?? query.id,
        queryName: activeCte?.name ?? query.queryName,
        activeTab: 'main',
        tables: [],
        columns: [],
        joins: [],
        ctes: [],
        mainQueryBackup: null,
        selectStateBackup: null,
        sets: [],
        using: [],
        where: [],
      };
      const metadata = { tables: databaseMetadata.tables, columns: databaseMetadata.columns,
        constraints: databaseMetadata.constraints };
      const statements = splitSqlStatements(sql);
      if (!statements.length) throw new Error('Enter at least one SQL statement.');
      canMapParserLocation = statements.length === 1 && sql === sql.trim() && normalizeSqlForCanvas(sql) === sql;
      if (statements.length > 1) {
        if (activeCte) throw new Error('Import multiple statements from the main workspace.');
        const firstId = Math.max(query.id, ...(queries || []).map((item) => item.id)) + 1;
        const imported = statements.map((statement, index) => {
          const id = firstId + index;
          try {
            return prepareCanvasImport(statement, { ...cleanSlateQuery, id, queryName: 'Query ' + id },
              metadata, queries || []);
          } catch (error) {
            throw new Error('Statement ' + (index + 1) + ': ' + (error instanceof Error ? error.message : String(error)));
          }
        });
        const [first, ...rest] = imported;
        dispatch(importQueryWorkspaces(query, first, rest));
        setApplySqlFeedback({
          type: 'success',
          message: translations[language.code].queryBuilder.applyBatchSuccess.replace('{count}', String(imported.length)),
        });
        return;
      }
      const scope = activeCte ? visibleCtes(query, false) : [];
      const self = recursiveCteReference(query);
      if (self) scope.push(self);
      const mappedQuery = prepareCanvasImport(statements[0], cleanSlateQuery, metadata, queries || [], scope);
      if (activeCte) {
        if (mappedQuery.queryType !== 'SELECT') throw new Error('CTE workspaces only accept SELECT statements.');
        dispatch(updateActiveCteFromCanvas(mappedQuery, queries || []));
      } else {
        dispatch(setActiveQuery(mappedQuery));
      }
      setApplySqlFeedback({
        type: 'success',
        message: translations[language.code].queryBuilder.applyToCanvasSuccess,
      });
    } catch (error) {
      const text = translations[language.code].queryBuilder;
      const errorMessage = error instanceof Error ? error.message.trim() : '';
      const detail = errorMessage && !/[\r\n]|\b(?:password|host|port)\s*[:=]|\bconnection(?:\s+(?:string|details?))?\s*[:=]|\bstack trace\b/i
        .test(errorMessage)
        ? errorMessage
        : '';
      const location = canMapParserLocation ? getParserErrorLocation(error) : null;
      const locationText = location
        ? ` ${text.applySqlErrorLocation.replace('{0}', String(location.line)).replace('{1}', String(location.column))}`
        : '';
      setApplySqlFeedback({
        type: 'danger',
        message: detail
          ? `${text.applySqlErrorDetail.replace('{0}', detail)}${locationText}`
          : text.applySqlErrorFallback,
      });
    }
  };

  // Function to save flow state (nodes and viewport)
  const saveFlowState = useCallback(
    (nodes: QueryFlowNode[], viewport: Viewport) => {
      const state: SavedFlowState = {
        nodes,
        viewport,
      };
      sessionStorage.setItem(flowStateKey, JSON.stringify(state));
    },
    [flowStateKey],
  );

  // Custom onNodesChange handler to save positions to sessionStorage
  const handleNodesChange = useCallback(
    (changes: NodeChange<QueryFlowNode>[]) => {
      const updated = applyNodeChanges(changes, nodes);
      if (isFlowDiagnosticsEnabled()) {
        const positionChanges = changes.filter((change) => change.type === 'position');
        const dimensionChanges = changes.filter((change) => change.type === 'dimensions');
        if (positionChanges.length > 0 || dimensionChanges.length > 0) {
          console.debug('[flow diagnostics] node changes', {
            changes: [...positionChanges, ...dimensionChanges],
            nodes: updated.map(({ id, position }) => ({ id, position })),
          });
        }
      }
      const dimensionChanges = changes.filter((change) => change.type === 'dimensions');
      const immediateChanges = changes.filter((change) => change.type !== 'dimensions');

      if (immediateChanges.length > 0) {
        setNodes((currentNodes) => applyNodeChanges(immediateChanges, currentNodes));
      }
      if (dimensionChanges.length > 0) {
        pendingDimensionChanges.current.push(...dimensionChanges);
        if (dimensionUpdateFrame.current === null) {
          dimensionUpdateFrame.current = window.requestAnimationFrame(() => {
            const queuedChanges = pendingDimensionChanges.current;
            pendingDimensionChanges.current = [];
            dimensionUpdateFrame.current = null;
            setNodes((currentNodes) => applyNodeChanges(queuedChanges, currentNodes));
          });
        }
      }

      if (reactFlowInstance.current) {
        saveFlowState(updated, reactFlowInstance.current.getViewport());
      }

      const completedPositionChanges = changes.filter(
        (change) => change.type === 'position' && change.dragging === false,
      );
      if (completedPositionChanges.length > 0) {
        const positions = completedPositionChanges.flatMap((change) => {
          if (!('id' in change)) {
            return [];
          }
          const node = updated.find((item) => item.id === change.id);
          const tableId = node?.data?.table.id;
          return node?.position && typeof tableId === 'number' ? [{ id: tableId, position: node.position }] : [];
        });
        if (positions.length > 0) {
          dispatch({ type: UPDATE_TABLE_POSITIONS, payload: positions });
        }
      }
    },
    [dispatch, nodes, setNodes, saveFlowState],
  );

  useEffect(
    () => () => {
      if (dimensionUpdateFrame.current !== null) {
        window.cancelAnimationFrame(dimensionUpdateFrame.current);
      }
    },
    [],
  );

  // Handle viewport changes (pan & zoom)
  const onViewportChange = useCallback<OnMove>(
    (event, viewport) => {
      if (isFlowDiagnosticsEnabled()) {
        console.debug('[flow diagnostics] viewport changed', viewport);
      }
      saveFlowState(nodes, viewport);
    },
    [nodes, saveFlowState],
  );

  // Function to get ReactFlow instance
  const onInit = useCallback(
    (instance: ReactFlowInstance<QueryFlowNode, ReactFlowEdge>) => {
      reactFlowInstance.current = instance;
      const savedFlowState =
        sessionStorage.getItem(flowStateKey) ||
        ((query.activeTab || 'main') === 'main' ? sessionStorage.getItem(legacyFlowStateKey) : null);

      if (query.id === 0 && tables.length > 0 && !savedFlowState) {
        window.requestAnimationFrame(() => {
          instance.fitView({ padding: 0.2 });
        });
      }
    },
    [flowStateKey, legacyFlowStateKey, query.activeTab, query.id, tables.length],
  );

  function parseHandleId(handleId: string) {
    // Match the structure: tableId-columnName-side-type
    // Find last 2 parts (e.g. 'left' + 'target') then pull out the rest as column name
    const parts = handleId.split('-');
    const tableId = parseInt(parts[0], 10);
    const handleType = parts[parts.length - 1]; // source/target
    const side = parts[parts.length - 2] as 'left' | 'right'; // left/right
    const columnName = parts.slice(1, parts.length - 2).join('-'); // support dash in column names

    return { tableId, columnName, side, handleType };
  }

  // Create nodes from tables
  useEffect(() => {
    // Try to load saved flow state from sessionStorage
    const saved =
      sessionStorage.getItem(flowStateKey) ||
      ((query.activeTab || 'main') === 'main' ? sessionStorage.getItem(legacyFlowStateKey) : null);
    let savedState: SavedFlowState | null = null;

    if (saved) {
      try {
        const parsedState = JSON.parse(saved);
        // Validate that the parsed state has the expected structure
        if (
          parsedState &&
          typeof parsedState === 'object' &&
          Array.isArray(parsedState.nodes) &&
          parsedState.viewport &&
          typeof parsedState.viewport === 'object'
        ) {
          savedState = parsedState;
        } else {
          console.warn('Invalid saved flow state structure');
        }
      } catch (e) {
        console.warn('Invalid saved flow state', e);
      }
    }

    if (tables.length === 0) {
      const frameId = window.requestAnimationFrame(() => {
        setNodes([]);
        if (savedState?.viewport) {
          window.requestAnimationFrame(() => reactFlowInstance.current?.setViewport(savedState?.viewport as Viewport));
        }
      });
      return () => window.cancelAnimationFrame(frameId);
    }

    // Calculate how many tables per row
    const tablesPerRow = Math.floor(containerWidth / gridConfig.horizontalSpacing);

    // Create nodes for each table
    const newNodes: QueryFlowNode[] = [];
    tables.forEach((table, index) => {
      // Check if we have a saved position for this table
      const savedNode = savedState?.nodes?.find(
        (n) => n.id === getFlowNodeId(query.id, activeWorkspaceId, table.id) || n.id === `table-${table.id}`,
      );
      const savedPosition = savedNode?.position || table.position;

      if (savedPosition) {
        // If a saved position exists, use it
        newNodes.push({
          id: getFlowNodeId(query.id, activeWorkspaceId, table.id),
          type: 'tableNode',
          position: { ...savedPosition },
          data: {
            table,
            index,
            isDraggable: !['DELETE', 'UPDATE'].includes(queryType),
          },
          dragHandle: '.table-drag-handle',
          draggable: !['DELETE', 'UPDATE'].includes(queryType),
        });
        return;
      }

      // If no saved position, find the leftmost node
      const rightMostNode = newNodes.reduce<QueryFlowNode | null>((rightmost, node) => {
        return !rightmost || node.position.x > rightmost.position.x ? node : rightmost;
      }, null);

      // Place the new node to the right of the leftmost node
      const xPos = rightMostNode
        ? rightMostNode.position.x + (rightMostNode.measured?.width ? rightMostNode.measured.width + 100 : 250)
        : -600; // Position from the left edge - same for all queries
      const yPos = rightMostNode
        ? rightMostNode.position.y
        : Math.floor(index / tablesPerRow) * gridConfig.verticalSpacing + 50;

      newNodes.push({
        id: getFlowNodeId(query.id, activeWorkspaceId, table.id),
        type: 'tableNode',
        position: { x: xPos, y: yPos },
        data: {
          table,
          index,
          isDraggable: !['DELETE', 'UPDATE'].includes(queryType),
        },
        dragHandle: '.table-drag-handle',
        draggable: !['DELETE', 'UPDATE'].includes(queryType),
      });
    });

    let viewportFrameId: number | null = null;
    let fitViewFrameId: number | null = null;
    const frameId = window.requestAnimationFrame(() => {
      setNodes((currentNodes) => {
        const measurements = new Map(currentNodes.map(({ id, measured }) => [id, measured]));
        return newNodes.map((node) => {
          // Dropping the measurement resets React Flow's internals and re-observes the same DOM node.
          const measured = measurements.get(node.id);
          return measured ? { ...node, measured } : node;
        });
      });
      viewportFrameId = window.requestAnimationFrame(() => {
        if (savedState?.viewport) {
          reactFlowInstance.current?.setViewport(savedState.viewport as Viewport);
        } else if ((query.activeTab || 'main') === 'main' && !hasInitialMainFit.current) {
          hasInitialMainFit.current = true;
          fitViewFrameId = window.requestAnimationFrame(() => {
            reactFlowInstance.current?.fitView({ padding: 0.2 });
          });
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(frameId);
      if (viewportFrameId !== null) {
        window.cancelAnimationFrame(viewportFrameId);
      }
      if (fitViewFrameId !== null) {
        window.cancelAnimationFrame(fitViewFrameId);
      }
    };
  }, [tables, containerWidth, queryType, setNodes, query.id, activeWorkspaceId, flowStateKey, legacyFlowStateKey]);

  const getMarker = (joinType: string) => {
    const marker = {
      type: MarkerType.ArrowClosed,
      color: 'black',
    };

    switch (joinType) {
      case 'full':
      case 'outer':
        return { markerStart: marker, markerEnd: marker };
      case 'left':
        // Arrow TO secondary table → secondary is NOT main side
        return { markerEnd: marker };
      case 'right':
        // Arrow TO main table → main side gets the arrow start
        return { markerStart: marker };
      case 'inner':
      case 'cross':
      default:
        return {};
    }
  };

  useEffect(() => {
    if (!joins || joins.length === 0 || !tables || tables.length === 0) {
      const frameId = window.requestAnimationFrame(() => setEdges([]));
      return () => window.cancelAnimationFrame(frameId);
    }

    // For Main query, add a small delay to ensure nodes are properly positioned
    const createEdges = () => {
      const newEdges = joins.flatMap((join: JoinType): ReactFlowEdge[] => {
        return join.conditions.map((condition, condIndex) => {
          const sourceId = getFlowNodeId(query.id, activeWorkspaceId, condition.main_table.id);
          const targetId = getFlowNodeId(query.id, activeWorkspaceId, condition.secondary_table.id);
          const sourceSide = condition.main_table.joinHandleSide || 'right';
          const targetSide = condition.secondary_table.joinHandleSide || 'left';
          const sourceHandle = `${condition.main_table.id}-${condition.main_column}-${sourceSide}-source`;
          const targetHandle = `${condition.secondary_table.id}-${condition.secondary_column}-${targetSide}-target`;

          const markerConfig = getMarker(join.type);

          const edgeId = `join-${query.id}-${join.id}-${condIndex}`;

          return {
            id: edgeId,
            source: sourceId,
            target: targetId,
            style: {
              stroke: 'black',
              strokeWidth: 3,
              strokeDasharray: join.type === 'cross' ? '5,5' : 'none',
              cursor: 'pointer',
            },
            sourceHandle,
            targetHandle,
            type: 'joinEdge',
            animated: false,
            ...markerConfig,
            data: {
              isLabelOpen: true,
              join,
              condition,
              mainTable:
                condition.main_table.table_alias !== ''
                  ? condition.main_table.table_alias
                  : condition.main_table.table_name,
              secondaryTable:
                condition.secondary_table.table_alias !== ''
                  ? condition.secondary_table.table_alias
                  : condition.secondary_table.table_name,
              sourceColumn: condition.main_column,
              targetColumn: condition.secondary_column,
              isActive: edgeId === activeEdgeId,
              setIsActiveNull: () => {
                setActiveEdgeId(null);
              },
            },
          };
        });
      });

      // @ts-ignore - bypass TypeScript for edge type assignment
      setEdges(newEdges);
    };

    const frameId = window.requestAnimationFrame(createEdges);
    return () => window.cancelAnimationFrame(frameId);
  }, [joins, setEdges, tables, activeEdgeId, query.id, activeWorkspaceId]);

  // Handle new connections

  const onConnect = (params: Connection) => {
    // console.log('tables', query.tables);
    // Extract table and column IDs from the source and target handles
    const sourceHandleId = params.sourceHandle;
    const targetHandleId = params.targetHandle;

    if (sourceHandleId && targetHandleId) {
      // Extract table and column IDs from the handles
      // Format is expected to be like "{tableId}-{columnName}-right" or "{tableId}-{columnName}-left"
      let source = parseHandleId(sourceHandleId);
      let target = parseHandleId(targetHandleId);

      if (source.tableId === target.tableId) {
        return;
      }

      if (source && target) {
        const sourceTableId = source.tableId;
        const targetTableId = target.tableId;

        const sourceColumnName = source.columnName;
        const targetColumnName = target.columnName;

        const sourceTable = tables.find((table) => table.id === sourceTableId);
        const targetTable = tables.find((table) => table.id === targetTableId);

        if (!sourceTable || !targetTable) return;

        const sourceTableSelectedIndex = sourceTable.selectIndex;
        const targetTableSelectedIndex = targetTable.selectIndex;

        const firstTableId = Math.min(sourceTableSelectedIndex, targetTableSelectedIndex);

        let mainTable, secondaryTable;
        let mainColumnName, secondaryColumnName;
        let mainSide, secondarySide;
        // always make first table in tables row the main table
        if (sourceTableSelectedIndex === firstTableId) {
          mainTable = sourceTable;
          mainColumnName = sourceColumnName;
          mainSide = source.side;

          secondaryTable = targetTable;
          secondaryColumnName = targetColumnName;
          secondarySide = target.side;
        } else if (targetTableSelectedIndex === firstTableId) {
          mainTable = targetTable;
          mainColumnName = targetColumnName;
          mainSide = target.side;

          secondaryTable = sourceTable;
          secondaryColumnName = sourceColumnName;
          secondarySide = source.side;
        } else {
          // If neither is first table, default to source as main
          mainTable = sourceTable;
          mainColumnName = sourceColumnName;
          mainSide = source.side;

          secondaryTable = targetTable;
          secondaryColumnName = targetColumnName;
          secondarySide = target.side;
        }

        // figure out what join type to use if there are previous joins with the same involved tables
        const involvedTablesSorted = [sourceTableId, targetTableId].sort().join('::');
        const existingJoin = joins.find((join) => {
          if (join.conditions.length > 0) {
            const existingMainId = join.main_table.id;
            const existingSecondaryId = join.conditions[0].secondary_table.id;
            const existingPairKey = [existingMainId, existingSecondaryId].sort().join('::');
            return existingPairKey === involvedTablesSorted;
          }
          return false;
        });

        const joinType = existingJoin ? existingJoin.type : 'inner'; // Use existing type if found

        const newJoin: JoinType = {
          id: joins.length,
          type: joinType,
          color: '#' + Math.floor(Math.random() * 16777215).toString(16),
          main_table: {
            id: mainTable.id,
            table_schema: mainTable.table_schema,
            table_name: mainTable.table_name,
            table_alias: mainTable.table_alias,
            table_type: mainTable.table_type,
            columns: mainTable.columns,
          },
          conditions: [
            {
              id: 0,
              main_column: mainColumnName,
              main_table: {
                joinHandleSide: mainSide,
                id: mainTable.id,
                table_schema: mainTable.table_schema,
                table_name: mainTable.table_name,
                table_alias: mainTable.table_alias,
                table_type: mainTable.table_type,
                columns: mainTable.columns,
                selectIndex: mainTable.selectIndex,
              },
              secondary_column: secondaryColumnName,
              secondary_table: {
                joinHandleSide: secondarySide,
                id: secondaryTable.id,
                table_schema: secondaryTable.table_schema,
                table_name: secondaryTable.table_name,
                table_alias: secondaryTable.table_alias,
                table_type: secondaryTable.table_type,
                columns: secondaryTable.columns,
                selectIndex: secondaryTable.selectIndex,
              },
            },
          ],
        };

        // console.log({ targetTable });
        const join = _.cloneDeep(newJoin); // safe clone if needed
        const newEdgeId = `join-${query.id}-${join.id}-0`;

        // Add the edge to React Flow for visualization with the join data
        // @ts-ignore - bypass TypeScript for edge type in addEdge
        setEdges((eds) => {
          const updatedEdges = addEdge(
            {
              ...params,
              id: `join-${query.id}-${join.id}`,
              type: 'joinEdge',
              animated: false,
              style: {
                stroke: 'black',
                strokeWidth: 3,
                strokeDasharray: join.type === 'cross' ? '5,5' : 'none',
                cursor: 'pointer',
              },
              markerEnd: {
                type: MarkerType.ArrowClosed,
              },
              data: {
                isLabelOpen: true,
                join,
                condition: join.conditions[0],
                mainTable: sourceTable.table_alias !== '' ? sourceTable.table_alias : sourceTable.table_name,
                secondaryTable: targetTable?.table_name !== '' ? targetTable.table_alias : targetTable.table_name,
                sourceColumn: source.columnName,
                targetColumn: target.columnName,
              },
            },
            eds,
          );

          return updatedEdges;
        });

        // Add the join first
        dispatch(addJoin(join, true));

        // Then update it to ensure it's properly registered
        dispatch(updateJoin(join));
        setTimeout(() => {
          setActiveEdgeId(newEdgeId);
        }, 100);
      }
    }

    // Highlight edges after connection
    // highlightEdges();
  };

  return (
    <div className="mt-0 pr-2">
      <NavBar />
      {queryType !== 'SELECT' && queryType !== 'UPDATE' && query.ctes?.length ? (
        <Alert color="info" className="py-2 mb-2">
          {translations[language.code].navBar.cteDmlNotice.replace('{statementType}', queryType)}
        </Alert>
      ) : null}
      {(queryType === 'SELECT' || queryType === 'UPDATE') && <QueryCteTabs />}
      {cteAddedFeedback && (
        <Alert color="success" className="py-2 mb-2" role="status">
          {cteAddedFeedback}
        </Alert>
      )}
      {queryType === 'SELECT' && activeCte && (
        <div className="d-flex align-items-center justify-content-between flex-wrap border rounded px-3 py-2 mb-2 bg-light">
          <div>
            <strong>{translations[language.code].queryBuilder.cteWorkspaceHeader} {activeCte.name}</strong>
            {activeCte.recursive && <div className="small">{translations[language.code].queryBuilder.recursiveCteLabel}</div>}
            {renderRecursiveCteClauses(activeCte).map((clause) => <div className="small" key={clause}>{clause}</div>)}
            {activeCte.materialization && <div className="small">{activeCte.materialization}</div>}
            {Boolean(activeCte.columnAliases?.length) && (
              <div className="small">
                {translations[language.code].queryBuilder.cteOutputAliases} · {activeCte.columnAliases?.join(', ')}
              </div>
            )}
          </div>
          <div className="d-flex flex-wrap">
            <Button
              type="button"
              size="sm"
              color="primary"
              className="mr-2"
              aria-label={translations[language.code].queryBuilder.previewCte}
              disabled={query.querying}
              onClick={() => {
                onCtePreviewStart();
                setPreviewRequestId((requestId) => requestId + 1);
                dispatch(executeCtePreview());
              }}
            >
              {translations[language.code].queryBuilder.previewCte}
            </Button>
            {(query.mainQueryBackup?.queryType !== 'UPDATE' || activeCteTable) && <Button
              type="button"
              color="primary"
              className="mr-2 font-weight-bold shadow-sm"
              aria-label={
                activeCteTable
                  ? translations[language.code].queryBuilder.showInMain
                  : translations[language.code].queryBuilder.addCteToMain
              }
              onClick={() => {
                if (activeCteTable) {
                  pendingMainCteFocus.current = activeCteTable.id;
                  dispatch(setActiveTab('main'));
                  return;
                }
                const tableId = dispatch(addCteToMainQuery(activeCte.id));
                pendingMainCteFocus.current = tableId;
                setCteAddedFeedback(
                  translations[language.code].queryBuilder.cteAddedToMainSuccess.replace('{0}', activeCte.name),
                );
              }}
            >
              {activeCteTable
                ? translations[language.code].queryBuilder.showInMain
                : translations[language.code].queryBuilder.addCteToMain}
            </Button>}
            <Button
              type="button"
              size="sm"
              color="secondary"
              aria-label={translations[language.code].queryBuilder.backToMain}
              onClick={() => dispatch(setActiveTab('main'))}
            >
              {translations[language.code].queryBuilder.backToMain}
            </Button>
          </div>
        </div>
      )}
      <ReactFlowProvider>
        <div ref={containerRef} className="grid-container">
          {['SELECT'].includes(queryType) && (
            <>
              {canvasLayout === 'hidden' ? (
                <Button
                  type="button"
                  color="light"
                  className="w-100 text-left mb-2 canvas-show-banner"
                  aria-label={translations[language.code].queryBuilder.canvasShow}
                  onClick={() => setCanvasLayout(previousVisibleCanvasLayout.current)}
                >
                  ▼ {translations[language.code].queryBuilder.canvasShow}
                </Button>
              ) : (
                <div className="d-flex justify-content-end align-items-center mb-1 canvas-layout-toolbar">
                  <Button
                    type="button"
                    size="sm"
                    color={canvasLayout === 'compact' ? 'secondary' : 'light'}
                    aria-pressed={canvasLayout === 'compact'}
                    aria-label={translations[language.code].queryBuilder.canvasCompact}
                    onClick={() => setVisibleCanvasLayout('compact')}
                  >
                    ⤢ {translations[language.code].queryBuilder.canvasCompact}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    color={canvasLayout === 'expanded' ? 'secondary' : 'light'}
                    aria-pressed={canvasLayout === 'expanded'}
                    className="ml-1"
                    aria-label={translations[language.code].queryBuilder.canvasExpanded}
                    onClick={() => setVisibleCanvasLayout('expanded')}
                  >
                    ⤢ {translations[language.code].queryBuilder.canvasExpanded}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    color="light"
                    className="ml-1"
                    aria-label={translations[language.code].queryBuilder.canvasFit}
                    onClick={fitCanvasToView}
                  >
                    ⛶ {translations[language.code].queryBuilder.canvasFit}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    color="light"
                    className="ml-1"
                    aria-label={translations[language.code].queryBuilder.canvasHide}
                    onClick={() => {
                      previousVisibleCanvasLayout.current = canvasLayout;
                      setCanvasLayout('hidden');
                    }}
                  >
                    {translations[language.code].queryBuilder.canvasHide}
                  </Button>
                </div>
              )}
              <div
                className="canvas-flow-viewport"
                style={{
                  height: canvasLayout === 'hidden' ? '0px' : canvasLayout === 'compact' ? '280px' : '550px',
                  borderWidth: canvasLayout === 'hidden' ? '0' : '1px',
                }}
                aria-hidden={canvasLayout === 'hidden'}
              >
                {query.tables.length === 0 && (
                  <div className={'flow-cover'}>{translations[language.code].queryBuilder.selectTableToStart}</div>
                )}

                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={handleNodesChange}
                  onEdgesChange={onEdgesChange}
                  onConnect={onConnect}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'copy';
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const cteId = event.dataTransfer.getData(CTE_DRAG_DATA_TYPE);
                    const cte = query.ctes?.find((item) => item.id === cteId);
                    if (cte) {
                      dispatch(addTable(createCteTable(cte)));
                    }
                  }}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  zoomOnScroll={true}
                  preventScrolling={false}
                  panOnDrag={true}
                  minZoom={0.2}
                  maxZoom={1}
                  onPaneClick={() => {
                    setActiveEdgeId(null);
                  }}
                  defaultViewport={defaultViewport}
                  onMove={onViewportChange}
                  onInit={onInit}
                  proOptions={{ hideAttribution: true }}
                  className="react-flow-container"
                  onEdgeClick={(event, clickedEdge) => {
                    setActiveEdgeId(clickedEdge.id);
                  }}
                >
                  <Controls />
                  <Background gap={16} color="#f8f8f8" />
                  <MiniMap zoomable pannable />
                  <CanvasNodeLayoutSync layout={canvasLayout} />

                  <Panel position="top-left" style={{ margin: '4px', boxShadow: 'none', border: 'none' }}>
                    <div className="p-1 bg-light" style={{ fontSize: '14px', lineHeight: '100%' }}>
                      <small>
                        {query.tables.length > 1 && (
                          <>
                            {translations[language.code].queryBuilder.dragToConnect} <br />
                          </>
                        )}
                        {translations[language.code].queryBuilder.generatedSQL}
                      </small>
                    </div>
                  </Panel>
                </ReactFlow>
              </div>
            </>
          )}

          {/* Display fixed tables for DELETE/UPDATE queries */}
          {['DELETE', 'UPDATE', 'INSERT'].includes(queryType) && (
            <div className="fixed-tables mt-3">
              {tables.map((table, index) => (
                <div key={`fixed-table-${table.id}`}>
                  <TableTypeWrapper index={index}>
                    <QueryTable key={`query-table-${index}-${table.id}`} id={`query-table-${index}`} data={table} />
                  </TableTypeWrapper>
                </div>
              ))}
            </div>
          )}
        </div>
      </ReactFlowProvider>
      <QueryTabs key={queryType} />
      <div className="my-2">
        <div className="d-flex align-items-center flex-wrap">
          {tables.length ? (
            <>
              <DownloadSQLButton />
              <DownloadCSVButton />
            </>
          ) : null}
          <Button type="button" color="primary" className="mr-2" onClick={onCodeShortcut}>
            {codeVisible
              ? translations[language.code].queryBuilder.scrollToTop
              : translations[language.code].queryBuilder.viewSQLCode}
          </Button>
        </div>
      </div>
      {!queryValid && (
        <Alert color="danger" className="w-25">
          {translations[language.code].queryBuilder.invalidQuery}
        </Alert>
      )}
      <ResultTabs
        previewRequestId={previewRequestId}
        onReturnToEditor={onReturnToEditor}
        onApplySql={handleApplySqlToCanvas}
        applySqlFeedback={applySqlFeedback}
      />
    </div>
  );
};

export const QueryPage: React.FC = () => {
  const { tables, queryValid, queryType } = useAppSelector((state) => state.query);
  const { activeTableId } = useAppSelector((state) => state.tableView);
  const scrollbarsRef = useRef<Scrollbars>(null);
  const [codeVisible, setCodeVisible] = useState(false);
  const savedEditorScrollTop = useRef(0);

  const saveEditorScrollPosition = () => {
    const scrollEl = (scrollbarsRef.current as any)?.view as HTMLElement | undefined;
    savedEditorScrollTop.current = scrollEl?.scrollTop || 0;
  };

  const returnToEditor = () => {
    const scrollEl = (scrollbarsRef.current as any)?.view;
    scrollEl?.scrollTo({
      top: savedEditorScrollTop.current,
      behavior: 'smooth',
    });
  };

  const scrollToBottom = () => {
    const scrollEl = (scrollbarsRef.current as any)?.view;
    scrollEl?.scrollTo({
      top: scrollEl.scrollHeight,
      behavior: 'smooth',
    });
  };

  const scrollToTop = () => {
    const scrollEl = (scrollbarsRef.current as any)?.view;
    scrollEl?.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  };

  useEffect(() => {
    const el = (scrollbarsRef.current as any)?.view;
    if (!el) return;

    const handleCodeVisibility = () => {
      const scrollTop = el.scrollTop;
      const scrollHeight = el.scrollHeight;
      const clientHeight = el.clientHeight;

      const visibleBottom = scrollTop + clientHeight;
      const codeAreaStart = scrollHeight - window.innerHeight * 0.3;

      setCodeVisible(visibleBottom >= codeAreaStart);
    };

    el.addEventListener('scroll', handleCodeVisibility);
    return () => el.removeEventListener('scroll', handleCodeVisibility);
  }, []);

  return (
    <Container fluid>
      <Row>
        <Col sm="2" className="py-2 vh-100 d-flex bg-light">
          <SideBar />
        </Col>
        <Col sm="10" className="pr-0" id={'query-area'}>
          <Scrollbars ref={scrollbarsRef} id={'query-area-scroll'}>
            {activeTableId === null ? (
              <QueryBuilder
                queryValid={queryValid}
                tables={tables}
                queryType={queryType}
                codeVisible={codeVisible}
                onCodeShortcut={codeVisible ? scrollToTop : scrollToBottom}
                onCtePreviewStart={saveEditorScrollPosition}
                onReturnToEditor={returnToEditor}
              />
            ) : (
              <div className="mt-0 pr-2">
                <NavBar />
                <TableView tableId={activeTableId} />
              </div>
            )}
          </Scrollbars>
        </Col>
      </Row>
    </Container>
  );
};

export default QueryPage;
