// Copyright 2026 The OpenSandbox Authors
// 
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
// 
//     http://www.apache.org/licenses/LICENSE-2.0
// 
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { PlusOutlined } from '@ant-design/icons';
import { Button, Select, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { sandboxApi } from '../api/client';
import type { Sandbox } from '../api/types';
import { sandboxLabelsColumn } from '../components/SandboxLabelTags';
import { SandboxStateTag } from '../components/SemanticTags';
import { formatDateTime, formatDuration, SANDBOX_STATES, sandboxDisplayName } from '../utils/format';
import { sandboxShellPath } from '../utils/shellPath';

export function SandboxListPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [stateFilter, setStateFilter] = useState<string | undefined>();
  const [items, setItems] = useState<Sandbox[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const data = await sandboxApi.list({
        pageSize: 50,
        state: stateFilter,
      });
      setItems(data.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [stateFilter]);

  const columns: ColumnsType<Sandbox> = [
    {
      title: 'Name / ID',
      render: (_, r) => (
        <Link to={`/sandboxes/${r.id}`}>{sandboxDisplayName(r)}</Link>
      ),
    },
    sandboxLabelsColumn<Sandbox>(),
    {
      title: 'Status',
      dataIndex: ['status', 'state'],
      render: (s: string | undefined) => <SandboxStateTag state={s} />,
    },
    {
      title: 'Image',
      render: (_, r) => r.image?.uri ?? '—',
      ellipsis: true,
    },
    {
      title: 'Uptime',
      render: (_, r) => formatDuration(r.runtimeSummary?.wallClockSeconds),
    },
    {
      title: 'Remaining',
      render: (_, r) =>
        r.runtimeSummary?.remainingSeconds !== undefined
          ? formatDuration(r.runtimeSummary.remainingSeconds)
          : '—',
    },
    {
      title: 'Created At',
      dataIndex: 'createdAt',
      width: 200,
      render: (v: string | undefined) => formatDateTime(v),
    },
    {
      title: 'Actions',
      render: (_, r) => (
        <Space>
          <Link to={`/sandboxes/${r.id}?tab=logs`}>日志</Link>
          {r.status?.state === 'Running' ? (
            <Link to={sandboxShellPath(r.id)}>Shell</Link>
          ) : (
            <Typography.Text type="secondary">Shell</Typography.Text>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Sandbox
        </Typography.Title>
        <Space>
          <Select
            allowClear
            placeholder="Filter by status"
            style={{ width: 180 }}
            value={stateFilter}
            onChange={setStateFilter}
            options={SANDBOX_STATES.map((s) => ({ label: s, value: s }))}
          />
          <Button onClick={() => void load()}>Refresh</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/sandboxes/new')}>
            Create Sandbox
          </Button>
        </Space>
      </Space>
      <Table
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={items}
        pagination={false}
        scroll={{ x: 'max-content' }}
      />
    </div>
  );
}
