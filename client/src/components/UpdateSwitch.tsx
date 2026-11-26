import React from 'react';
import { CustomInput } from 'reactstrap';
import { updateColumn } from '../actions/queryActions';
import { useAppDispatch } from '../hooks';
import { QueryColumnType } from '../types/queryTypes';
import _ from 'lodash';

interface UpdateSwitchProps {
  column: QueryColumnType;
}

const UpdateSwitch: React.FC<UpdateSwitchProps> = ({ column }) => {
  const dispatch = useAppDispatch();

  const handleChange = () => {
    const updatedColumn = {
      ..._.cloneDeep(column),
      value_enabled: !column.value_enabled,
    };
    dispatch(updateColumn(updatedColumn));
  };

  return (
    <CustomInput
      id={`column-value-switch-${column.id}`}
      name="valueSwitch"
      key={column.id}
      type="switch"
      checked={column.value_enabled}
      onChange={handleChange}
    />
  );
};

export default UpdateSwitch;
