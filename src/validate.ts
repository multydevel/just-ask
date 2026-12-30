import { Validator, type Schema } from '@cfworker/json-schema';
import type { jsonSchemaValidator } from '@modelcontextprotocol/server';
import { findContact } from './contacts';

type Args = Record<string, any>;
type Rules = (args: Args) => string[];

const check = (schema: unknown, value: unknown) => new Validator(schema as Schema, '2020-12', false).validate(value);

/** One message per bad field, with enough detail for an assistant to fix the request. */
function schemaErrors(schema: any, input: unknown): string[] {
  const result = check(schema, input);
  if (result.valid) return [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return ['Arguments must be an object.'];

  const args = input as Args;
  const properties: Args = schema.properties;
  const errors: string[] = [];
  for (const name of schema.required ?? []) {
    if (!(name in args)) errors.push(`${name}: required. ${hint(properties[name])}`);
  }
  for (const [name, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, name)) {
      errors.push(`${name}: unknown field. Allowed fields: ${Object.keys(properties).join(', ')}.`);
      continue;
    }
    const field = check(properties[name], value);
    if (!field.valid) errors.push(`${name}: ${field.errors.at(-1)!.error} ${hint(properties[name])}`);
  }
  return errors.length > 0 ? errors : result.errors.map((e) => `${e.instanceLocation}: ${e.error}`);
}

function hint(property: any): string {
  const allowed = property.enum ?? property.items?.enum;
  return [property.description, allowed && `Allowed values: ${allowed.join(', ')}.`].filter(Boolean).join(' ');
}

// Rules the JSON schema cannot express. They run only on schema-valid input.

const dateOrder: Rules = ({ date_from, date_to }) =>
  date_from && date_to && date_to < date_from ? ['date_to: must not be before date_from. Check both dates with the user.'] : [];

export const RULES: Record<string, Rules> = {
  publish: (args) => {
    const { price_amount: amount, currency, price_unit: unit } = args;
    const errors = dateOrder(args);
    if (unit === 'free' || unit === 'negotiable') {
      if (amount !== undefined || currency !== undefined) {
        errors.push(`price_amount, currency: omit both when price_unit is ${unit}. If the user named a price, set price_unit to what it is for.`);
      }
    } else if (amount === undefined || currency === undefined) {
      errors.push(`price_amount, currency: both are required when price_unit is ${unit}. Ask the user; if there is no fixed price, use price_unit free or negotiable.`);
    }
    for (const name of ['title', 'description', 'area']) {
      const found = args[name] && findContact(args[name]);
      if (found) errors.push(`${name}: seems to contain ${found}. Remove it; contacts are not allowed in public text.`);
    }
    return errors;
  },
  search: (args) => {
    const errors = dateOrder(args);
    if (args.price !== undefined && !(args.currency && args.price_unit)) {
      errors.push('price: requires currency and price_unit. Add both, or omit price.');
    }
    return errors;
  },
};

/** Plugs the checks above into the MCP SDK, which runs them before a tool handler. */
export function validatorFor(tool: string): jsonSchemaValidator {
  return {
    getValidator: <T>(schema: unknown) => (input: unknown) => {
      let errors = schemaErrors(schema, input);
      if (errors.length === 0) errors = RULES[tool]?.(input as Args) ?? [];
      return errors.length === 0
        ? { valid: true as const, data: input as T, errorMessage: undefined }
        : { valid: false as const, data: undefined, errorMessage: errors.join(' | ') };
    },
  };
}
