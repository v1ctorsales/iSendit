import { Link } from 'react-router-dom';
import { ctaClasses } from './cta-classes';

/** Link com cara de botão (navegação interna). */
export function CtaLink({ to, variant, size, className, children, ...props }) {
  return (
    <Link to={to} className={ctaClasses({ variant, size, className })} {...props}>
      {children}
    </Link>
  );
}
