export function canOperate(actor: {role: string; permissions?: string[]}, action: string): boolean {
  return actor.role === 'ADMIN' || (actor.role === 'STAFF' && !!actor.permissions?.some(p => p === action || p === action.toUpperCase().replaceAll('.', '_')));
}
