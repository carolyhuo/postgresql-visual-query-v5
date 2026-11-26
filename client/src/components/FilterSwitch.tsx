import React from 'react';
import { CustomInput } from 'reactstrap';
import { updateColumn } from '../actions/queryActions';
import { useAppSelector, useAppDispatch } from '../hooks';
import { QueryColumnType } from '../types/queryTypes';

interface FilterSwitchProps {
  column: QueryColumnType;
  only: boolean;
}

const FilterSwitch: React.FC<FilterSwitchProps> = ({ column, only }) => {
  const returningAll = useAppSelector((state) => state.query.returning);
  const dispatch = useAppDispatch();

  const handleChange = () => {
    const field = only ? 'returningOnly' : 'returning';
    dispatch(updateColumn({ ...column, [field]: !column[field] }));
  };

  return (
    <CustomInput
      id={`column-${only ? 'returningOnly' : 'returning'}-${column.id}`}
      name={only ? 'returningOnly' : 'returning'}
      key={column.id}
      type="switch"
      checked={only ? column.returningOnly : column.returning}
      disabled={only ? false : returningAll}
      onChange={handleChange}
    />
  );
};

export default FilterSwitch;
