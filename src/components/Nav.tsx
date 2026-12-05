import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { Menu, X, ArrowRight, Mail, Phone, Instagram } from 'lucide-react';
import { business } from '../config';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';
const LINKS = [
  { to: '/', label: 'Home' },

  { to: '/services', label: 'Services' },

  { to: '/guide', label: 'Pre-appointment guide' },
];

export function Nav() {
  const location = useLocation();

  const navigate = useNavigate();

  const { season, isSeasonal } = useSeasonalTheme();

  const [open, setOpen] = useState(false);

  const close = useCallback(() => {
    setOpen(false);
    document.body.classList.remove('menu-open');
  }, []);

  useEffect(() => {
    if (open) {
      document.body.classList.add('menu-open');
    } else {
      document.body.classList.remove('menu-open');
    }
    return () => document.body.classList.remove('menu-open');
  }, [open]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };

    window.addEventListener('keydown', handleKey);

    return () => window.removeEventListener('keydown', handleKey);
  }, [close]);

  return (
    <>
      <a href="#content" className="skip-link">
        Skip to content
      </a>

      <header className="header" aria-label="Site header">
        <div className="header-inner">
          <Link
            to="/"

            className="header-brand"

            onClick={() => {
              navigate('/');

              close();
            }}

            aria-label="StyledByC home"
          >
            <img src="/styledbyC.png" alt="StyledByC" fetchPriority="high" />
            {isSeasonal && (
              <span className="sbc-logo-hat" aria-label="Santa hat" aria-hidden="true">
                🎅
              </span>
            )}
            {isSeasonal && (
              <span className="sbc-logo-sparkle" aria-hidden="true">
                {season === 'christmas' ? '✦' : '✦✧'}
              </span>
            )}
          </Link>

          <nav className="header-nav" aria-label="Main navigation">
            {LINKS.map((link) => (
              <Link
                key={link.to}

                to={link.to}

                className={isSeasonal ? 'sbc-nav-link' : undefined}

                aria-current={location.pathname === link.to ? 'page' : undefined}

                onClick={close}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <button
            className="header-menu-btn"
            aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((p) => !p)}
          >
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </header>

      <nav className={`mobile-nav ${open ? 'open' : ''}`} id="mobile-nav">
        <button
          className="mobile-nav-close"

          aria-label="Close navigation menu"

          onClick={close}
        >
          <X size={22} />
        </button>

        <nav aria-label="Mobile navigation">
          {LINKS.map((link) => (
            <Link
              key={link.to}

              to={link.to}

              className={isSeasonal ? 'sbc-nav-link' : undefined}

              aria-current={location.pathname === link.to ? 'page' : undefined}

              onClick={close}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="mobile-nav-book">
          <a href={`mailto:${business.email}`} className="btn-link">
            <Mail size={14} /> Contact us
          </a>

          <Link
            to="/book"
            className={`btn btn-primary ${isSeasonal ? 'sbc-nav-cta' : ''}`}
            onClick={close}
          >
            Book an appointment <ArrowRight size={15} />
          </Link>

          {business.instagramUrl && (
            <a
              href={business.instagramUrl}

              target="_blank"

              rel="noopener noreferrer"

              className="btn-link"

              style={{ marginTop: 12, display: 'inline-flex' }}
            >
              <Instagram size={14} /> Instagram
            </a>
          )}

          <a
            href={`tel:${business.phone.replace(/\s/g, '')}`}

            className="btn-link"

            style={{ marginTop: 8, display: 'inline-flex' }}
          >
            <Phone size={14} /> Call us
          </a>
        </div>
      </nav>
    </>
  );
}
