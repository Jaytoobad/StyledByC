import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { ArrowRight, Users, Clock } from 'lucide-react';
import { SectionHeading } from '../components/SectionHeading';

export function ClientTypeSelector() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const service = searchParams.get('service') || '';

  return (
    <main className="client-selector" id="content">
      <div className="container">
        <SectionHeading align="left" as="h1">
          Are you a new or <em>returning client?</em>
        </SectionHeading>
        <p className="selector-sub">
          Choose your client type to start your booking. New clients complete a brief brow
          consultation and upload brow photos. Returning clients verify their previous booking by
          phone or email, then go straight to the calendar.
        </p>

        <div className="selector-options">
          <button
            type="button"
            className="btn btn-primary selector-card"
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
        </div>

        <div className="selector-note">
          <p>
            Both options use the same booking calendar. Once a slot is booked, it becomes
            unavailable to everyone else.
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
