import { useId, type ComponentPropsWithoutRef } from 'react';
import { FieldError } from './FieldError';

type TextFieldProps = { label: string; error?: string } & (
  | ({ multiline: true } & ComponentPropsWithoutRef<'textarea'>)
  | ({ multiline?: false } & ComponentPropsWithoutRef<'input'>)
);

export function TextField({ label, error, ...props }: TextFieldProps) {
  const errorId = useId();
  const { multiline, ...controlProps } = props;
  const accessibility = {
    'aria-invalid': Boolean(error),
    'aria-describedby': error ? errorId : undefined,
  };
  return <div>
    <label>{label}
      {multiline
        ? <textarea {...controlProps as ComponentPropsWithoutRef<'textarea'>} {...accessibility} />
        : <input {...controlProps as ComponentPropsWithoutRef<'input'>} {...accessibility} />}
    </label>
    <FieldError id={errorId} message={error} />
  </div>;
}
