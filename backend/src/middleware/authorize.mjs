// Role checks run on the server. Hiding a button in Angular is not an access control.
export function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue.', requestId: req.requestId } });
    const roles = req.user.roles || ['student'];
    if (!allowed.some((role) => roles.includes(role))) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not have permission to do this.', requestId: req.requestId } });
    }
    next();
  };
}
