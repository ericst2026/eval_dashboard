import { Alert } from 'antd';
import { PageTitle } from '../components/common.jsx';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { LlmCard } from './System.jsx';

/** Settings (administrators): the analysis LLM that drafts training reports and AI analyses. */
export default function Settings() {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  return (
    <>
      <PageTitle title={t('Settings')} sub={t('Analysis LLM used for training reports and AI analyses')} />
      {isAdmin ? <LlmCard /> : <Alert type="info" showIcon message={t('Only administrators can change the settings.')} />}
    </>
  );
}
