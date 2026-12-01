import PropTypes from 'prop-types';
import AdaptiveMedia from './AdaptiveMedia';

export default function SafetyMasthead({ children, photo, description = '' }) {
  return <header className="safety-masthead">
    <div className="page-intro">{children}</div>
    <AdaptiveMedia source={photo} description={description} className="masthead-photo" />
  </header>;
}
SafetyMasthead.propTypes = {
  children: PropTypes.node.isRequired, photo: PropTypes.string.isRequired, description: PropTypes.string,
};
