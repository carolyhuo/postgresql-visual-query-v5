import React, { useState } from 'react';
import { Button, ButtonGroup, Tooltip } from 'reactstrap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import _ from 'lodash';
import { Handle, Position } from '@xyflow/react';
import { useAppSelector, useAppDispatch } from '../hooks';
import { addColumn } from '../actions/queryActions';
import { iconPicker } from '../utils/iconPicker';
import { QueryColumnType } from '../types/queryTypes';
import { IconProp } from '@fortawesome/fontawesome-svg-core';

interface TableColumnProps {
  id: string;
  data: QueryColumnType;
}

const TableColumn: React.FC<TableColumnProps> = ({ id, data }) => {
  const dispatch = useAppDispatch();
  const columns = useAppSelector((state) => state.query.columns);
  const joins = useAppSelector((state) => state.query.joins);
  const tables = useAppSelector((state) => state.query.tables);
  const query = useAppSelector((state) => state.query);

  const [toggleStatus, setToggleStatus] = useState(false);
  const [typeButton, setTypeButton] = useState<HTMLButtonElement | null>(null);
  const [foreignKeys] = useState(() =>
    data.constraints.filter((constraint) => constraint.constraint_type.localeCompare('FOREIGN KEY') === 0),
  );

  const toggle = () => {
    setToggleStatus(!toggleStatus);
  };

  const handleOnChange = () => {
    dispatch(addColumn(data));
  };

  const btnSelected = columns.some(
    (column) => _.isEqual(column.table_id, data.table_id) && _.isEqual(column.column_name, data.column_name),
  )
    ? 'success'
    : 'light';

  const lineRelations = [];

  if (joins) {
    // Find joins where current column is the main column
    const mainColumnJoins = joins.filter((join) =>
      join.conditions.some(
        (condition) =>
          _.isEqual(condition?.main_table?.id, data.table_id) && _.isEqual(condition.main_column, data.column_name),
      ),
    );

    if (mainColumnJoins.length > 0) {
      for (let i = 0; i < mainColumnJoins.length; i++) {
        const join = mainColumnJoins[i];
        const secondaryTable = join.conditions[0].secondary_table;
        const secondaryColumnName = join.conditions[0].secondary_column;
        const secondaryId = `${secondaryTable.id}-column-${secondaryColumnName}`;
        lineRelations.push({
          targetId: secondaryId,
          style: { strokeColor: 'blue', strokeWidth: 1 },
        });
      }
    }
  }

  // Create a unique ID for this column for React Flow connections
  const columnId = `${data.table_id}-${data.column_name}`;

  return (
    <div
      className="d-flex align-items-center position-relative"
      data-column-id={`${data.table_id}-${data.column_name}`}
      id={`${data.table_id}-column-${data.column_name}`}
    >
      {query.queryType === 'SELECT' && data.column_name !== '*' && tables.length > 1 && (
        <>
          {/* Add React Flow connection handles */}
          <Handle
            type="source"
            id={`${columnId}-right-source`}
            position={Position.Right}
            style={{
              background: '#555',
              width: '14px',
              height: '14px',
              right: '-2px',
              zIndex: 2,
            }}
          />
          <Handle
            type="target"
            id={`${columnId}-right-target`}
            position={Position.Right}
            style={{
              background: '#555',
              width: '14px',
              height: '14px',
              right: '-2px',
              zIndex: 1,
            }}
          />

          {/* Left side: source & target */}
          <Handle
            type="source"
            id={`${columnId}-left-source`}
            position={Position.Left}
            style={{
              background: '#555',
              width: '14px',
              height: '14px',
              left: '-2px',
              zIndex: 2,
            }}
          />
          <Handle
            type="target"
            id={`${columnId}-left-target`}
            position={Position.Left}
            style={{
              background: '#555',
              width: '14px',
              height: '14px',
              left: '-2px',
              zIndex: 1,
            }}
          />
        </>
      )}

      <ButtonGroup size="sm" className="btn-block my-1 p-0 px-1">
        <Button
          color={btnSelected}
          className="text-left d-flex flex-row align-items-center w-100 px-1 border"
          id={`${id}-type`}
          innerRef={setTypeButton}
          onClick={handleOnChange}
        >
          {data.constraints.some((c) => c.constraint_type.localeCompare('PRIMARY KEY') === 0) && (
            <div className="mr-2 px-2 bg-info text-light rounded-pill">PK</div>
          )}
          <div className="text-truncate d-flex">
            {!data.constraints.some((c) => c.constraint_type.localeCompare('PRIMARY KEY') === 0) && (
              <span className={`mr-1 px-2 ${btnSelected === 'light' ? 'text-info' : 'text-light'}`}>
                <FontAwesomeIcon icon={iconPicker(data.data_type) as IconProp} />
              </span>
            )}
            <div className="text-truncate">{data.column_name}</div>
          </div>
        </Button>
        {typeButton && (
          <Tooltip
            placement="left"
            isOpen={toggleStatus}
            target={typeButton}
            toggle={toggle}
            modifiers={{
              preventOverflow: { enabled: false },
              hide: { enabled: false },
            }}
            delay={{ show: 0, hide: 0 }}
          >
            {data.data_type}
          </Tooltip>
        )}
        {foreignKeys.length > 0 && (
          <Button outline color="info" id={id} type="button">
            <FontAwesomeIcon icon={'external-link-square-alt' as IconProp} />
          </Button>
        )}
      </ButtonGroup>
    </div>
  );
};

export default TableColumn;
