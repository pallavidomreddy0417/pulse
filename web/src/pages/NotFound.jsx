import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { EmptyState } from '../components/ui.jsx';

export default function NotFound() {
  return (
    <EmptyState
      icon={Compass}
      title="Page not found"
      description="The page you were looking for does not exist or was moved."
      action={
        <Link to="/" className="btn-primary">
          Back to overview
        </Link>
      }
      className="mt-10"
    />
  );
}
