import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { ArrowRight, Users, Clock, Zap } from 'lucide-react';
import { SectionHeading } from '../components/SectionHeading';

export function ClientTypeSelector() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const service = searchParams.get('service') || '';

  return (
    <main className="client-selector" id="content">
      <div className="container">
        <SectionHeading align="left" as="h1">
          New, <em>returning</em>, or <em>guest?</em>
        </SectionHeading>
        <p className="selector-sub">
          Choose how you would like to book. New clients complete a brief brow consultation and
          upload brow photos. Returning clients verify their previous booking and skip straight to
          the calendar. Guests book quickly without creating a profile.
        </p>

        <div className="selector-options">
          <button
            type="button"
            className="btn btn-secondary selector-card"
            onClick={() => {
              const q = service ? `?service=${encodeURIComponent(service)}` : '';
              navigate(`/book/new${q}`);
            }}
          >
            <div className="selector-icon">
              <Users size={24} />
            </div>
            <span className="selector-title">New client</span>
            <span className="selector-desc">Consultation questionnaire + brow photos</span>
            <ArrowRight size={14} className="selector-arrow" />
          </button>

          <button
            type="button"
            className="btn btn-secondary selector-card"
            onClick={() => {
              const q = service ? `?service=${encodeURIComponent(service)}` : '';
              navigate(`/book/returning${q}`);
            }}
          >
            <div className="selector-icon">
              <Clock size={24} />
            </div>
            <span className="selector-title">Returning client</span>
            <span className="selector-desc">Verify previous booking, then calendar</span>
            <ArrowRight size={14} className="selector-arrow" />
          </button>

          <button
            type="button"
            className="btn btn-secondary selector-card"
            onClick={() => {
              const q = service ? `?service=${encodeURIComponent(service)}` : '';
              navigate(`/book/guest${q}`);
            }}
          >
            <div className="selector-icon">
              <Zap size={24} />
            </div>
            <span className="selector-title">Book as guest</span>
            <span className="selector-desc">Quick booking, no profile needed</span>
            <ArrowRight size={14} className="selector-arrow" />
          </button>
        </div>

        <div className="selector-note">
          <p>
            All options use the same booking calendar. Once a slot is booked, it becomes unavailable
            to everyone else.
          </p>
        </div>

        <div style={{ marginTop: 32 }}>
          <Link to="/services" className="btn-link">
            View services
          </Link>
        </div>
      </div>
    </main>
  );
}
