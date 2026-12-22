import React, { useEffect, useMemo, useState } from 'react';
import _ from 'lodash';
import { Button, Input, CustomInput } from 'reactstrap';
import { removeColumn, updateColumn } from '../actions/queryActions';
import { bannedWords } from '../utils/bannedWords';
import { useAppDispatch, useAppSelector } from '../hooks';
import { QueryColumnType } from '../types/queryTypes';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faGripVertical } from '@fortawesome/free-solid-svg-icons';
import { Draggable } from 'react-beautiful-dnd';
import { getScalarFunctions, getAggregateFunctions, getAvailableWindowFunctions, splitWindowPartition } from '../utils/functionUtils';
import { translations } from '../utils/translations';

const quoteIdentifier = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

interface QueryCreationTableColumnProps {
  data: QueryColumnType;
  id: string;
  index: number;
  conditionCount: number;
  conditionRowHeight: number;
  partitionRowHeight: number;
}

const QueryCreationTableColumn: React.FC<QueryCreationTableColumnProps> = ({
  data,
  id,
  index,
  conditionCount,
  conditionRowHeight,
  partitionRowHeight,
}) => {
  const dispatch = useAppDispatch();
  const { columns, queries, query, language } = useAppSelector((store) => ({
    distinct: store.query.distinct,
    queries: store.queries.filter((query) => query.id !== 0).sort((query1, query2) => query1.id - query2.id),
    columns: store.query.columns,
    query: store.query,
    language: store.settings.language,
  }));
  const [filterValid, setFilterValid] = useState(true);

  const scalarFunctions = getScalarFunctions();
  const singleLineFunctions = getAggregateFunctions();
  const availableWindowFunctions = getAvailableWindowFunctions(data.data_type || '');
  const windowFunctionOptions = Array.from(new Set([
    ...availableWindowFunctions,
    ...(data.window_function_name ? [data.window_function_name] : []),
  ]));
  const partitionKeys = data.is_window_function ? splitWindowPartition(data.window_partition_by) : [];
  const [windowArguments, setWindowArguments] = useState(data.window_function_arguments || '');
  const [windowArgumentsNotice, setWindowArgumentsNotice] = useState(false);
  const [windowPartition, setWindowPartition] = useState(data.window_partition_by || '');
  const [windowSort, setWindowSort] = useState(data.window_order_by || '');
  const [aggregateFilter, setAggregateFilter] = useState(data.aggregate_filter || '');
  const [useSqlSort, setUseSqlSort] = useState(false);
  const [windowFrame, setWindowFrame] = useState(data.window_frame || '');
  useEffect(() => {
    setWindowArguments(data.window_function_arguments || '');
    setWindowFrame(data.window_frame || '');
  }, [query.activeTab, data.window_function_name, data.window_function_arguments, data.window_frame]);
  const windowColumnOptions = useMemo(() => {
    const sourceColumns = query.tables.flatMap((table) =>
      table.columns.map((column) => ({
        ...column,
        table_name: table.table_name,
        table_alias: table.table_alias,
      })),
    );
    return Array.from(new Map(
      [...sourceColumns, ...columns]
        .filter((column) =>
          column.column_name && column.column_name !== '*' && column.column_name === column.column_name_original,
        )
        .map((column) => {
          const tableRef = column.table_alias || column.table_name;
          const columnRef = tableRef
            ? `${quoteIdentifier(tableRef)}.${quoteIdentifier(column.column_name)}`
            : quoteIdentifier(column.column_name);
          const label = `${tableRef ? `${tableRef}.` : ''}${column.column_name}${
            column.column_alias ? ` (${column.column_alias})` : ''
          }`;
          return [columnRef, label] as const;
        }),
    ).entries());
  }, [columns, query.tables]);
  const windowOrderDirection = data.window_order_by?.match(/\s+(ASC|DESC)$/i)?.[1]?.toUpperCase() || 'ASC';
  useEffect(() => {
    setUseSqlSort(false);
  }, [query.activeTab, query.id, data.window_function_name]);
  useEffect(() => {
    setWindowPartition(data.window_partition_by || '');
    setWindowSort(data.window_order_by || '');
    setAggregateFilter(data.aggregate_filter || '');
  }, [query.activeTab, data.window_order_by, data.aggregate_filter, data.window_partition_by]);
  const windowOrderColumn = data.window_order_by?.replace(/\s+(ASC|DESC)$/i, '') || '';

  const advancedPartition = partitionKeys.some((key) => !windowColumnOptions.some(([value]) => value === key));
  const advancedWindowOrder = useSqlSort || Boolean(windowOrderColumn &&
    !windowColumnOptions.some(([value]) => value === windowOrderColumn));

  const [conditionsData, setConditionsData] = useState<string[]>(data.column_conditions);
  const [showQuerySuggestions, setShowQuerySuggestions] = useState<boolean>(false);
  const [cursorPosition, setCursorPosition] = useState<number>(0);
  const [activeInputIndex, setActiveInputIndex] = useState<number>(-1);
  const textareaRefs = React.useRef<(HTMLTextAreaElement | HTMLInputElement | null)[]>([]);
  const [isCanShowDisabled, setIsCanShowDisabled] = useState(
    !data.column_alias && !data.column_name && !data.table_name,
  );

  // Local state for input fields
  const [columnName, setColumnName] = useState(data.column_name);
  const [columnAlias, setColumnAlias] = useState(data.column_alias);
  const [tableName, setTableName] = useState(data.table_name);

  // Reset conditions data when query ID changes
  useEffect(() => {
    setConditionsData(data.column_conditions);
    setColumnName(data.column_name);
    setColumnAlias(data.column_alias);
    setTableName(data.table_name);
  }, [query.id, data.column_conditions, data.column_name, data.column_alias, data.table_name]);

  // Get filtered query suggestions based on what user has typed after '{'
  const getFilteredQuerySuggestions = () => {
    if (!showQuerySuggestions || activeInputIndex === -1) return [];

    const filterValue = conditionsData[activeInputIndex] || '';
    const lastOpenBraceIndex = filterValue.lastIndexOf('{', cursorPosition);

    if (lastOpenBraceIndex === -1) return [];

    const closeBraceIndex = filterValue.indexOf('}', lastOpenBraceIndex);

    // Check if cursor is between braces
    if (closeBraceIndex !== -1 && cursorPosition > closeBraceIndex) return [];

    const endIndex = closeBraceIndex !== -1 && closeBraceIndex < cursorPosition ? closeBraceIndex : cursorPosition;

    const partialQuery = filterValue
      .substring(lastOpenBraceIndex + 1, endIndex)
      .trim()
      .toLowerCase();

    if (partialQuery === '') {
      return queries.map((query) => query.queryName);
    }
    return queries.filter((q) => q.queryName.toLowerCase().includes(partialQuery)).map((q) => q.queryName);
  };

  // Handle selecting a query from suggestions
  const handleSelectQuery = (queryName: string) => {
    if (activeInputIndex === -1) return;

    const filterValue = conditionsData[activeInputIndex] || '';
    const lastOpenBraceIndex = filterValue.lastIndexOf('{', cursorPosition);

    if (lastOpenBraceIndex === -1) return;

    const closeBraceIndex = filterValue.indexOf('}', lastOpenBraceIndex);

    let newValue = '';
    if (closeBraceIndex !== -1 && closeBraceIndex > lastOpenBraceIndex) {
      // Replace existing query name between braces
      newValue = filterValue.substring(0, lastOpenBraceIndex + 1) + queryName + filterValue.substring(closeBraceIndex);
    } else {
      // Insert query name and add closing brace if needed
      newValue =
        filterValue.substring(0, lastOpenBraceIndex + 1) + queryName + '}' + filterValue.substring(cursorPosition);
    }

    setConditionsData((prevData) => {
      const newData = [...prevData];
      newData[activeInputIndex] = newValue;
      return newData;
    });

    setShowQuerySuggestions(false);

    // Focus back on textarea and position cursor after the inserted query name
    setTimeout(() => {
      const textarea = textareaRefs.current[activeInputIndex];
      if (textarea) {
        textarea.focus();
        const newPosition = lastOpenBraceIndex + queryName.length + 2; // +2 for { and }
        textarea.selectionStart = newPosition;
        textarea.selectionEnd = newPosition;
      }
    }, 0);
  };

  const updateFilterValue = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>, index: number) => {
    const target = e.target;
    const value = target.value;
    const cursorPos = target.selectionStart || 0;
    setCursorPosition(cursorPos);
    setActiveInputIndex(index);

    // Check if the user just typed an opening brace
    if (value[cursorPos - 1] === '{') {
      // Show query suggestions if there are any available queries
      if (queries.length > 0) {
        setShowQuerySuggestions(true);
      }

      // Check if there's already a closing brace ahead
      const nextCloseBraceIndex = value.indexOf('}', cursorPos);

      // Only add a closing brace if one doesn't exist already
      if (nextCloseBraceIndex === -1) {
        // Create a new value with closing brace
        const newValue = value.substring(0, cursorPos) + '}' + value.substring(cursorPos);

        // Update the state
        setConditionsData((prevConditionsData) => {
          const newConditionsData = [...prevConditionsData];
          newConditionsData[index] = newValue;
          return newConditionsData;
        });

        // Position cursor between braces
        setTimeout(() => {
          if (target) {
            target.selectionStart = cursorPos;
            target.selectionEnd = cursorPos;
            target.focus();
          }
        }, 0);
      } else {
        // Just update with the current value
        setConditionsData((prevConditionsData) => {
          const newConditionsData = [...prevConditionsData];
          newConditionsData[index] = value;
          return newConditionsData;
        });
      }
    } else {
      // Check if we should show suggestions (we're between { and })
      const lastOpenBraceIndex = value.lastIndexOf('{', cursorPos - 1);
      const nextCloseBraceIndex = value.indexOf('}', lastOpenBraceIndex);

      if (
        lastOpenBraceIndex !== -1 &&
        cursorPos > lastOpenBraceIndex &&
        (nextCloseBraceIndex === -1 || cursorPos <= nextCloseBraceIndex) &&
        queries.length > 0
      ) {
        setShowQuerySuggestions(true);
      } else {
        setShowQuerySuggestions(false);
      }

      // Normal update without adding closing brace
      setConditionsData((prevConditionsData) => {
        const newConditionsData = [...prevConditionsData];
        newConditionsData[index] = value;
        return newConditionsData;
      });
    }
  };

  const handleFilterChange = (index: number) => {
    // First, create a deep copy of the original data
    const column = _.cloneDeep(data);

    // Make sure column_conditions exists
    if (!column.column_conditions) {
      column.column_conditions = [];
    }

    const filterValue = conditionsData[index];

    // Check if the value actually changed before updating
    if (column.column_conditions[index] === filterValue) {
      return; // No change, don't update
    }

    // Update the specific condition at the given index
    column.column_conditions[index] = filterValue;

    // Get the last two conditions
    const lastTwo = column.column_conditions.slice(-2);

    // Handle dynamic adding/removing of condition rows
    let shouldUpdate = true;

    // If this is the second-to-last condition and it's being filled
    if (index === column.column_conditions.length - 1 && filterValue !== '') {
      column.column_conditions.push(''); // Add new empty condition
    }
    // If the last two conditions are empty and we have more than 2 conditions
    else if (
      lastTwo.every((condition) => condition === '' || condition === null) &&
      column.column_conditions.length > 2
    ) {
      column.column_conditions.pop(); // Remove the last empty condition
    }

    // Check for banned words
    const filter = _.lowerCase(filterValue).split(' ');
    let contains = false;
    bannedWords.forEach((el) => {
      if (filter.includes(el)) {
        contains = true;
      }
    });

    if (contains) {
      setFilterValid(false);
    } else {
      setFilterValid(true);
      if (shouldUpdate) {
        dispatch(updateColumn(column));
      }
    }
  };

  const changeColumnOrder = (e: React.ChangeEvent<HTMLSelectElement>) => {
    let column = _.cloneDeep(data);
    const isOrdering = e.target.value !== '';

    column = {
      ...column,
      column_order: isOrdering,
      column_order_dir: e.target.value === 'ASC',
      // Clear nulls position when sort order is removed
      column_nulls_position: isOrdering ? column.column_nulls_position : '',
    };

    dispatch(updateColumn(column));
  };

  const handleSwitch = (e: React.ChangeEvent<HTMLInputElement>) => {
    let column = _.cloneDeep(data);
    column = {
      ...column,
      [e.target.name]: !column[e.target.name as keyof QueryColumnType],
    };
    dispatch(updateColumn(column));
  };

  const updateWindowSettings = (
    updates: Partial<
      Pick<QueryColumnType,
        'is_window_function' | 'window_function_name' | 'window_partition_by' |
        'window_order_by' | 'window_function_arguments' | 'window_frame' | 'aggregate_filter'
      >
    >,
  ) => {
    dispatch(updateColumn({ ..._.cloneDeep(data), ...updates }));
  };

  useEffect(() => {
    if (!data.column_alias && !data.column_name && !data.table_name) {
      let column = _.cloneDeep(data);
      column = {
        ...column,
        display_in_query: false,
      };
      dispatch(updateColumn(column));
      setIsCanShowDisabled(true);
    } else {
      setIsCanShowDisabled(false);
    }
  }, [data.column_alias, data.column_name, data.table_name]);

  const handleOnChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const name = e.target.name;
    const value = e.target.value;

    // Only update local state based on field name
    if (name === 'column_name') {
      setColumnName(value);
    } else if (name === 'column_alias') {
      setColumnAlias(value);
    } else if (name === 'table_name') {
      setTableName(value);
    }
  };

  const handleOnSave = (
    e:
      | React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>
      | React.ChangeEvent<HTMLInputElement>
      | React.ChangeEvent<HTMLSelectElement>,
  ) => {
    const name = e.target.name;
    const value = e.target.value;

    // Create a new column object based on the current data
    let column = {
      ..._.cloneDeep(data),
      [name]: name === 'column_order_nr' ? (value === '' ? null : parseInt(value, 10)) : value,
    };

    // If column_order_nr is set to a number, ensure column_order is true
    if (name === 'column_order_nr' && value !== '') {
      column = {
        ...column,
        column_order: true,
      };
    }

    // Update the state with the new column
    dispatch(updateColumn(column));
  };

  const handleRemoveColumn = () => {
    dispatch(removeColumn(data));
  };

  return (
    <Draggable draggableId={id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          style={{
            ...provided.draggableProps.style,
            display: 'flex',
            flexDirection: 'column',
            minWidth: '230px',
            maxWidth: '230px',
            width: '230px',
            flex: '0 0 230px',
            opacity: snapshot.isDragging ? 0.8 : 1,
            border: '1px solid #dee2e6',
            borderLeft: 'none',
            borderTop: 'none',
          }}
        >
          <div
            {...provided.dragHandleProps}
            style={{
              height: '30px',
              background: '#f0f0f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'grab',
              borderBottom: '1px solid #ddd',
            }}
          >
            <FontAwesomeIcon icon={faGripVertical} />
            <Button size={'sm'} className={'ml-4'} onClick={handleRemoveColumn}>
              X
            </Button>
          </div>

          {/* Column name */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <textarea
              rows={1}
              name="column_name"
              value={columnName}
              onChange={handleOnChange}
              onBlur={() => {
                const column = { ..._.cloneDeep(data), column_name: columnName };
                dispatch(updateColumn(column));
              }}
              className="form-control"
              style={{ resize: 'both' }}
            />
          </div>

          {/* Alias */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <Input
              type="text"
              name="column_alias"
              value={columnAlias}
              onChange={handleOnChange}
              onBlur={() => {
                const column = { ..._.cloneDeep(data), column_alias: columnAlias };
                dispatch(updateColumn(column));
              }}
              // placeholder="Alias"
            />
          </div>

          {/* Table */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <Input
              type="text"
              name="table_name"
              value={tableName}
              onChange={handleOnChange}
              onBlur={() => {
                const column = { ..._.cloneDeep(data), table_name: tableName };
                dispatch(updateColumn(column));
              }}
            />
          </div>

          {/* Aggregate */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <select
              name="column_aggregate"
              value={data.column_aggregate}
              onChange={(e) => {
                const column = _.cloneDeep(data);
                column.column_aggregate = e.target.value;
                dispatch(updateColumn(column));
              }}
              className="form-control"
            >
              <option value="" />
              {singleLineFunctions.map((func) => (
                <option key={func} value={func}>
                  {func}
                </option>
              ))}
            </select>
          </div>

          {/* Window function */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <div className="d-flex align-items-center">
              <CustomInput
                type="checkbox"
                id={`window-function-${id}`}
                label={translations[language.code].queryBuilder.enableWindowFunction}
                checked={Boolean(data.is_window_function)}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  updateWindowSettings({
                    is_window_function: enabled,
                    ...(enabled && !data.window_function_name ? { window_function_name: 'ROW_NUMBER' } : {}),
                  });
                }}
              />
              <select
                aria-label={translations[language.code].queryBuilder.windowFunctionLabel}
                value={data.window_function_name || ''}
                onChange={(e) => {
                  const nextFunction = e.target.value.toUpperCase();
                  const currentFunction = (data.window_function_name || '').toUpperCase();
                  const currentArguments = windowArguments.trim();
                  const isLagLeadSwitch = ['LAG', 'LEAD'].includes(nextFunction) &&
                    ['LAG', 'LEAD'].includes(currentFunction);
                  const clearArguments = Boolean(currentArguments) && !isLagLeadSwitch;
                  setWindowArguments(isLagLeadSwitch ? currentArguments : clearArguments ? '' : windowArguments);
                  setWindowArgumentsNotice(clearArguments);
                  updateWindowSettings({
                    window_function_name: e.target.value,
                    window_function_arguments: isLagLeadSwitch ? currentArguments || undefined : undefined,
                  });
                }}
                className="form-control form-control-sm ml-1"
                disabled={!data.is_window_function}
              >
                <option value="">{translations[language.code].queryBuilder.selectFunction}</option>
                {windowFunctionOptions.map((func) => (
                  <option key={func} value={func}>
                    {func}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <Input
              aria-label={translations[language.code].queryBuilder.windowArgumentsLabel}
              aria-describedby={windowArgumentsNotice ? `${id}-window-arguments-feedback` : undefined}
              value={windowArguments}
              onChange={(e) => {
                setWindowArguments(e.target.value);
                setWindowArgumentsNotice(false);
              }}
              onBlur={() => {
                const value = windowArguments.trim();
                if (value !== (data.window_function_arguments || '')) {
                  updateWindowSettings({ window_function_arguments: value || undefined });
                }
              }}
              disabled={!data.is_window_function}
            />
            {windowArgumentsNotice && (
              <small id={`${id}-window-arguments-feedback`} className="text-warning d-block mt-1" role="status">
                {translations[language.code].queryBuilder.windowArgumentsCleared}
              </small>
            )}
          </div>

          {/* Window PARTITION BY */}
          <div style={{ height: partitionRowHeight, padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            {advancedPartition ? (
              <Input
                aria-label={translations[language.code].queryBuilder.partitionByLabel + ' 1'}
                value={windowPartition}
                onChange={(event) => setWindowPartition(event.target.value)}
                onBlur={() => {
                  const value = windowPartition.trim();
                  if (value !== (data.window_partition_by || '')) updateWindowSettings({ window_partition_by: value });
                }}
              />
            ) : [...partitionKeys, ''].map((key, index) => (
              <div className="d-flex mb-1" key={index}>
                <select
                  aria-label={`${translations[language.code].queryBuilder.partitionByLabel} ${index + 1}`}
                  value={key}
                  onChange={(e) => {
                    const keys = [...partitionKeys];
                    keys[index] = e.target.value;
                    updateWindowSettings({ window_partition_by: keys.filter(Boolean).join(', ') });
                  }}
                  className="form-control"
                  disabled={!data.is_window_function}
                >
                  <option value="">{translations[language.code].queryBuilder.noWindowColumn}</option>
                  {windowColumnOptions.map(([value, label]) => (
                    <option key={value} value={value} disabled={value !== key && partitionKeys.includes(value)}>
                      {label}
                    </option>
                  ))}
                </select>
                {key && index > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    color="light"
                    className="ml-1"
                    aria-label={translations[language.code].queryBuilder.movePartitionUp}
                    onClick={() => {
                      const keys = [...partitionKeys];
                      [keys[index - 1], keys[index]] = [keys[index], keys[index - 1]];
                      updateWindowSettings({ window_partition_by: keys.join(', ') });
                    }}
                  >
                    ↑
                  </Button>
                )}
              </div>
            ))}
          </div>

          {/* Window ORDER BY */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <div className="d-flex">
              {advancedWindowOrder ? (
                <Input
                  aria-label={translations[language.code].queryBuilder.windowOrderByLabel}
                  disabled={!data.is_window_function}
                  value={windowSort}
                  onChange={(e) => setWindowSort(e.target.value)}
                  onBlur={() => {
                    const value = windowSort.trim();
                    if (value !== (data.window_order_by || '')) updateWindowSettings({ window_order_by: value });
                  }}
                />
              ) : <>
              <select
                aria-label={translations[language.code].queryBuilder.windowOrderByLabel}
                value={windowOrderColumn}
                onChange={(e) =>
                  updateWindowSettings({
                    window_order_by: e.target.value ? `${e.target.value} ${windowOrderDirection}` : '',
                  })
                }
                className="form-control"
                disabled={!data.is_window_function}
              >
                <option value="">{translations[language.code].queryBuilder.noWindowColumn}</option>
                {windowColumnOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                color="light"
                className="ml-1"
                disabled={!data.is_window_function || !windowOrderColumn}
                aria-label={
                  windowOrderDirection === 'ASC'
                    ? translations[language.code].queryBuilder.descL
                    : translations[language.code].queryBuilder.ascL
                }
                onClick={() =>
                  updateWindowSettings({
                    window_order_by: `${windowOrderColumn} ${windowOrderDirection === 'ASC' ? 'DESC' : 'ASC'}`,
                  })
                }
              >
                {windowOrderDirection}
              </Button>
              </>}
              {!advancedWindowOrder && (
                <Button size="sm" color="light" type="button" className="ml-1"
                  aria-label={translations[language.code].queryBuilder.editWindowOrderSql}
                  title={translations[language.code].queryBuilder.editWindowOrderSql}
                  disabled={!data.is_window_function}
                  onClick={() => setUseSqlSort(true)}
                >
                  SQL
                </Button>
              )}
            </div>
          </div>

          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <Input
              aria-label={translations[language.code].queryBuilder.windowFrameLabel}
              value={windowFrame}
              onChange={(e) => setWindowFrame(e.target.value)}
              onBlur={() => {
                const value = windowFrame.trim();
                if (value !== (data.window_frame || '')) updateWindowSettings({ window_frame: value });
              }}
              disabled={!data.is_window_function}
            />
          </div>

          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <Input
              aria-label={translations[language.code].queryBuilder.aggregateFilterLabel}
              value={aggregateFilter}
              onChange={(e) => setAggregateFilter(e.target.value)}
              onBlur={() => {
                const value = aggregateFilter.trim();
                if (value !== (data.aggregate_filter || '')) updateWindowSettings({ aggregate_filter: value });
              }}
              disabled={!data.column_aggregate && !data.is_window_function}
            />
          </div>

          {/* Scalar function */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <select
              name="column_single_line_function"
              value={data.column_single_line_function}
              onChange={(e) => {
                const column = _.cloneDeep(data);
                column.column_single_line_function = e.target.value;
                dispatch(updateColumn(column));
              }}
              className="form-control"
            >
              <option value="" />
              {scalarFunctions.map((func) => (
                <option key={func} value={func}>
                  {func}
                </option>
              ))}
            </select>
          </div>

          {query.explicitGrouping && (
            <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
              <CustomInput
                type="checkbox"
                id={'group-by-' + id}
                label="GROUP BY"
                checked={data.column_group_by}
                disabled={data.fullPredicate}
                onChange={handleSwitch}
                name="column_group_by"
              />
            </div>
          )}

          {/* Sort */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <select
              name="column_order"
              value={data.column_order ? (data.column_order_dir ? 'ASC' : 'DESC') : ''}
              onChange={changeColumnOrder}
              className="form-control"
            >
              <option value="" />
              <option value="ASC">{translations[language.code].queryBuilder.ascL}</option>
              <option value="DESC">{translations[language.code].queryBuilder.descL}</option>
            </select>
          </div>

          {/* Sort order */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <Input
              type="number"
              name="column_order_nr"
              value={data.column_order_nr || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                const value = e.target.value;
                if (value === '' || parseInt(value, 10) > 0) {
                  handleOnSave(e);
                }
              }}
              min="1"
              className="form-control"
              // placeholder="Sort order number"
            />
          </div>

          {/* Nulls position */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <select
              name="column_nulls_position"
              value={data.column_nulls_position || ''}
              onChange={(e) => {
                const column = _.cloneDeep(data);
                column.column_nulls_position = e.target.value;
                dispatch(updateColumn(column));
              }}
              className="form-control"
              disabled={!data.column_order}
            >
              <option value="" />
              <option value="FIRST">{translations[language.code].queryBuilder.nullsFirst}</option>
              <option value="LAST">{translations[language.code].queryBuilder.nullsLast}</option>
            </select>
          </div>

          {/* Show */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <CustomInput
              type="checkbox"
              id={`show-${id}`}
              label={translations[language.code].queryBuilder.showLabel}
              checked={data.display_in_query}
              disabled={isCanShowDisabled || data.fullPredicate}
              onChange={handleSwitch}
              name="display_in_query"
            />
          </div>

          {/* Remove Duplicates */}
          <div style={{ minHeight: '56px', padding: '0.5rem', borderBottom: '1px solid #ddd' }}>
            <CustomInput
              type="checkbox"
              id={`distinct-${id}`}
              label={translations[language.code].queryBuilder.distinctOnL}
              checked={data.column_distinct_on}
              onChange={handleSwitch}
              name="column_distinct_on"
            />
          </div>

          {/* Criteria */}
          {Array.from({ length: conditionCount }, (_, i) => (
            <div
              key={i}
              style={{
                height: conditionRowHeight,
                padding: '0 0.5rem',
                borderBottom: '1px solid #ddd',
                display: 'grid',
                gridTemplateRows: 'minmax(0, 1fr) auto minmax(0, 1fr)',
              }}
            >
              {data.column_aggregate && (
                <small id={`having-filter-${id}-${i}`} className="text-muted text-truncate" style={{ alignSelf: 'end' }}>
                  {translations[language.code].queryBuilder.havingFilterLabel}
                </small>
              )}
              <div className="position-relative" style={{ gridRow: 2 }}>
                <textarea
                  rows={1}
                  ref={(el) => {
                    textareaRefs.current[i] = el;
                  }}
                  aria-describedby={data.column_aggregate ? `having-filter-${id}-${i}` : undefined}
                  value={conditionsData[i] || ''}
                  onChange={(e) => updateFilterValue(e, i)}
                  onBlur={() => handleFilterChange(i)}
                  className={`form-control ${!filterValid && i === activeInputIndex ? 'is-invalid' : ''}`}
                  style={{
                    resize: 'none',
                    height: '36px',
                    minHeight: '36px',
                    padding: '6px 12px',
                    fontSize: '14px',
                    lineHeight: '1.5',
                  }}
                />
                {showQuerySuggestions && i === activeInputIndex && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      zIndex: 1000,
                      maxHeight: '200px',
                      overflowY: 'auto',
                      width: '200px',
                      background: 'white',
                      border: '1px solid #ccc',
                      borderRadius: '4px',
                    }}
                  >
                    {getFilteredQuerySuggestions().map((queryName) => (
                      <div
                        key={queryName}
                        onClick={() => handleSelectQuery(queryName)}
                        style={{
                          padding: '8px',
                          cursor: 'pointer',
                          borderBottom: '1px solid #eee',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#f0f0f0';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'white';
                        }}
                      >
                        {queryName}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Draggable>
  );
};

export default QueryCreationTableColumn;
