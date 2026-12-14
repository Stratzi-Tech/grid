import React from 'react';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MessageSquare, Clock } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { TicketHistory } from '../../lib/api/tickets';
import TicketComments from '../TicketComments';
import { HistoryPanel } from './HistoryPanel';

type ActivityTab = 'comments' | 'history' | 'worklogs';

interface ActivityTabsProps {
  activeTab: ActivityTab;
  setActiveTab: React.Dispatch<React.SetStateAction<ActivityTab>>;
  projectId: number;
  ticketId: number;
  history: TicketHistory[];
  historyLoading: boolean;
  historyError: string | null;
  onRetryHistory: () => void;
  /** Bumped when a comment is added outside the comments panel, so it re-fetches. */
  commentsRefreshKey?: number;
}

/** The ticket's Activity area: tab bar plus the Comments and History panels. */
export function ActivityTabs({ activeTab, setActiveTab, projectId, ticketId, history, historyLoading, historyError, onRetryHistory, commentsRefreshKey }: ActivityTabsProps) {
  const isMobile = useIsMobile();
  return (
                <div>
                  {/* Phones: the "Activity" tab above already names this section. */}
                  {!isMobile && <h4
                    style={{
                      margin: '0 0 20px',
                      fontSize: 'var(--text-body-lg)',
                      fontWeight: 600,
                      color: tokens.colors.neutral[900],
                    }}
                  >
                    Activity
                  </h4>}

                  {/* Tab Navigation */}
                  <div
                    style={{
                      display: 'flex',
                      gap: 4,
                      marginBottom: isMobile ? 16 : 24,
                      borderBottom: `2px solid ${tokens.colors.neutral[200]}`,
                    }}
                  >
                    {[
                      { id: 'comments' as const, label: 'Comments', icon: MessageSquare },
                      { id: 'history' as const, label: 'History', icon: Clock },
                      // HIDDEN (open-source launch): { id: 'worklogs' as const, label: 'Work Log', icon: Clock },
                    ].map((tab) => {
                      const Icon = tab.icon;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => setActiveTab(tab.id)}
                          style={{
                            padding: '12px 20px',
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: activeTab === tab.id ? tokens.colors.primary[600] : tokens.colors.neutral[600],
                            fontSize: 'var(--text-body-lg)',
                            fontWeight: 600,
                            cursor: 'pointer',
                            borderBottom: `2px solid ${activeTab === tab.id ? tokens.colors.primary[600] : 'transparent'}`,
                            marginBottom: -2,
                            transition: 'all 0.15s',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                          }}
                          onMouseEnter={(e) => {
                            if (activeTab !== tab.id) {
                              e.currentTarget.style.color = tokens.colors.neutral[800];
                              e.currentTarget.style.backgroundColor = tokens.colors.neutral[50];
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (activeTab !== tab.id) {
                              e.currentTarget.style.color = tokens.colors.neutral[600];
                              e.currentTarget.style.backgroundColor = 'transparent';
                            }
                          }}
                        >
                          <Icon size={16} />
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Tab Content */}
                  {activeTab === 'comments' && (
                    <TicketComments
                      projectId={projectId}
                      ticketId={ticketId}
                      refreshKey={commentsRefreshKey}
                    />
                  )}

                  {activeTab === 'history' && (
                    <HistoryPanel history={history} loading={historyLoading} error={historyError} onRetry={onRetryHistory} />
                  )}

                  {/* HIDDEN (open-source launch): Work Log tab panel
                  {activeTab === 'worklogs' && (
                    <div style={{ maxHeight: 600, overflowY: 'auto' }}>
                      ... worklog list + Log Work button ...
                    </div>
                  )}
                  */}
                </div>
  );
}
