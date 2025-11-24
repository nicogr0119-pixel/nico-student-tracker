import React, { useEffect, useState, useMemo } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  Button,
  FlatList,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

const FILTERS = {
  ALL: 'ALL',
  WEEK: 'WEEK',
  MONTH: 'MONTH',
};

export default function ExpenseScreen() {
  const db = useSQLiteContext();

  const [expenses, setExpenses] = useState([]);

  // Form state
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState('');

  // Filter state
  const [activeFilter, setActiveFilter] = useState(FILTERS.ALL);

  // Editing state
  const [editingId, setEditingId] = useState(null);

  // --- Helpers ---

  const getValidDateString = (input) => {
    const trimmed = (input || '').trim();
    if (trimmed) return trimmed; // assume user typed YYYY-MM-DD
    // default: today in YYYY-MM-DD
    return new Date().toISOString().slice(0, 10);
  };

  const resetForm = () => {
    setAmount('');
    setCategory('');
    setNote('');
    setDate('');
  };

  const loadExpenses = async () => {
    const rows = await db.getAllAsync(
      'SELECT * FROM expenses ORDER BY date DESC, id DESC;'
    );
    setExpenses(rows);
  };

  // --- CRUD: Add ---

  const addExpense = async () => {
    const amountNumber = parseFloat(amount);

    if (isNaN(amountNumber) || amountNumber <= 0) {
      // you could show an alert here
      return;
    }

    const trimmedCategory = category.trim();
    const trimmedNote = note.trim();
    const dateString = getValidDateString(date);

    if (!trimmedCategory) {
      return;
    }

    await db.runAsync(
      'INSERT INTO expenses (amount, category, note, date) VALUES (?, ?, ?, ?);',
      [amountNumber, trimmedCategory, trimmedNote || null, dateString]
    );

    resetForm();
    await loadExpenses();
  };

  // --- CRUD: Start/Cancel Edit ---

  const startEdit = (expense) => {
    setEditingId(expense.id);
    setAmount(String(expense.amount));
    setCategory(expense.category);
    setNote(expense.note ?? '');
    setDate(expense.date ?? '');
  };

  const cancelEdit = () => {
    setEditingId(null);
    resetForm();
  };

  // --- CRUD: Save Edit (UPDATE) ---

  const saveEdit = async () => {
    if (!editingId) return;

    const amountNumber = parseFloat(amount);
    if (isNaN(amountNumber) || amountNumber <= 0) {
      return;
    }

    const trimmedCategory = category.trim();
    const trimmedNote = note.trim();
    const dateString = getValidDateString(date);

    if (!trimmedCategory) {
      return;
    }

    await db.runAsync(
      'UPDATE expenses SET amount = ?, category = ?, note = ?, date = ? WHERE id = ?;',
      [amountNumber, trimmedCategory, trimmedNote || null, dateString, editingId]
    );

    cancelEdit();
    await loadExpenses();
  };

  // --- CRUD: Delete ---

  const deleteExpense = async (id) => {
    await db.runAsync('DELETE FROM expenses WHERE id = ?;', [id]);
    await loadExpenses();
  };

  // --- List item renderer ---

  const renderExpense = ({ item }) => (
    <TouchableOpacity
      style={[
        styles.expenseRow,
        editingId === item.id && styles.expenseRowEditing,
      ]}
      onPress={() => startEdit(item)}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.expenseAmount}>
          ${Number(item.amount).toFixed(2)}
        </Text>
        <Text style={styles.expenseCategory}>{item.category}</Text>
        {item.note ? <Text style={styles.expenseNote}>{item.note}</Text> : null}
        {item.date ? <Text style={styles.expenseDate}>{item.date}</Text> : null}
      </View>

      <TouchableOpacity onPress={() => deleteExpense(item.id)}>
        <Text style={styles.delete}>✕</Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

  // --- Filtering (All / This Week / This Month) ---

  const filteredExpenses = useMemo(() => {
    if (!expenses || expenses.length === 0) return [];

    if (activeFilter === FILTERS.ALL) {
      return expenses;
    }

    const now = new Date();

    if (activeFilter === FILTERS.WEEK) {
      const startOfWeek = new Date(now);
      startOfWeek.setHours(0, 0, 0, 0);
      const dayOfWeek = startOfWeek.getDay(); // 0 = Sunday
      startOfWeek.setDate(startOfWeek.getDate() - dayOfWeek);

      const endOfWeek = new Date(startOfWeek);
      endOfWeek.setDate(startOfWeek.getDate() + 6);
      endOfWeek.setHours(23, 59, 59, 999);

      return expenses.filter((exp) => {
        if (!exp.date) return false;
        const d = new Date(exp.date + 'T00:00:00');
        return d >= startOfWeek && d <= endOfWeek;
      });
    }

    if (activeFilter === FILTERS.MONTH) {
      const month = now.getMonth();
      const year = now.getFullYear();

      return expenses.filter((exp) => {
        if (!exp.date) return false;
        const d = new Date(exp.date + 'T00:00:00');
        return d.getMonth() === month && d.getFullYear() === year;
      });
    }

    return expenses;
  }, [expenses, activeFilter]);

  // --- Totals (Overall + by Category, based on filteredExpenses) ---

  const overallTotal = useMemo(
    () =>
      filteredExpenses.reduce(
        (sum, exp) => sum + (Number(exp.amount) || 0),
        0
      ),
    [filteredExpenses]
  );

  const categoryTotals = useMemo(() => {
    const totals = {};
    filteredExpenses.forEach((exp) => {
      const key = exp.category || 'Uncategorized';
      const amt = Number(exp.amount) || 0;
      totals[key] = (totals[key] || 0) + amt;
    });
    return totals;
  }, [filteredExpenses]);

  const currentFilterLabel = () => {
    switch (activeFilter) {
      case FILTERS.WEEK:
        return 'This Week';
      case FILTERS.MONTH:
        return 'This Month';
      default:
        return 'All Time';
    }
  };

  // --- Initial setup: table + migration + first load ---

  useEffect(() => {
    async function setup() {
      // Base table definition including date column
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          amount REAL NOT NULL,
          category TEXT NOT NULL,
          note TEXT,
          date TEXT NOT NULL
        );
      `);

      // Simple migration: add date column if it doesn't exist
      try {
        await db.execAsync(
          "ALTER TABLE expenses ADD COLUMN date TEXT NOT NULL DEFAULT (date('now'));"
        );
      } catch (e) {
        // Will throw if column already exists; that's expected
        console.log('Date column migration (likely already exists):', e.message);
      }

      await loadExpenses();
    }

    setup();
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.heading}>Student Expense Tracker</Text>

      {/* Filters */}
      <View style={styles.filterRow}>
        {[
          { key: FILTERS.ALL, label: 'All' },
          { key: FILTERS.WEEK, label: 'This Week' },
          { key: FILTERS.MONTH, label: 'This Month' },
        ].map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[
              styles.filterButton,
              activeFilter === f.key && styles.filterButtonActive,
            ]}
            onPress={() => setActiveFilter(f.key)}
          >
            <Text
              style={[
                styles.filterButtonText,
                activeFilter === f.key && styles.filterButtonTextActive,
              ]}
            >
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Analytics */}
      <View style={styles.analyticsCard}>
        <Text style={styles.analyticsTitle}>
          Total Spending ({currentFilterLabel()}):
        </Text>
        <Text style={styles.analyticsTotal}>
          ${overallTotal.toFixed(2)}
        </Text>

        <Text style={styles.analyticsSubtitle}>By Category</Text>
        {Object.keys(categoryTotals).length === 0 ? (
          <Text style={styles.analyticsEmpty}>No expenses in this view.</Text>
        ) : (
          Object.entries(categoryTotals).map(([cat, total]) => (
            <View key={cat} style={styles.analyticsCategoryRow}>
              <Text style={styles.analyticsCategoryLabel}>{cat}</Text>
              <Text style={styles.analyticsCategoryAmount}>
                ${total.toFixed(2)}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Add / Edit Form */}
      <View style={styles.form}>
        <TextInput
          style={styles.input}
          placeholder="Amount (e.g. 12.50)"
          placeholderTextColor="#9ca3af"
          keyboardType="numeric"
          value={amount}
          onChangeText={setAmount}
        />
        <TextInput
          style={styles.input}
          placeholder="Category (Food, Books, Rent...)"
          placeholderTextColor="#9ca3af"
          value={category}
          onChangeText={setCategory}
        />
        <TextInput
          style={styles.input}
          placeholder="Note (optional)"
          placeholderTextColor="#9ca3af"
          value={note}
          onChangeText={setNote}
        />
        <TextInput
          style={styles.input}
          placeholder="Date (YYYY-MM-DD, blank = today)"
          placeholderTextColor="#9ca3af"
          value={date}
          onChangeText={setDate}
        />
        <Button
          title={editingId ? 'Save Changes' : 'Add Expense'}
          onPress={editingId ? saveEdit : addExpense}
        />
        {editingId && (
          <View style={styles.editActionsRow}>
            <Button title="Cancel Edit" color="#6b7280" onPress={cancelEdit} />
          </View>
        )}
      </View>

      {/* Expenses List */}
      <FlatList
        data={filteredExpenses}
        keyExtractor={(item) => item.id.toString()}
        renderItem={renderExpense}
        ListEmptyComponent={
          <Text style={styles.empty}>No expenses yet.</Text>
        }
        style={{ flex: 1 }}
      />

      <Text style={styles.footer}>
        Tap a row to edit. Use filters to view All / This Week / This Month.
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#111827' },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 12,
  },
  form: {
    marginBottom: 12,
    gap: 8,
  },
  input: {
    padding: 10,
    backgroundColor: '#1f2937',
    color: '#fff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#374151',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  filterButton: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#4b5563',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterButtonActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  filterButtonText: {
    color: '#e5e7eb',
    fontSize: 14,
    fontWeight: '500',
  },
  filterButtonTextActive: {
    color: '#fff',
  },
  analyticsCard: {
    backgroundColor: '#1f2937',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#374151',
  },
  analyticsTitle: {
    color: '#9ca3af',
    fontSize: 12,
    marginBottom: 4,
  },
  analyticsTotal: {
    color: '#fbbf24',
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  analyticsSubtitle: {
    color: '#e5e7eb',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  analyticsEmpty: {
    color: '#9ca3af',
    fontSize: 12,
  },
  analyticsCategoryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  analyticsCategoryLabel: {
    color: '#e5e7eb',
    fontSize: 13,
  },
  analyticsCategoryAmount: {
    color: '#e5e7eb',
    fontSize: 13,
    fontWeight: '600',
  },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1f2937',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#1f2937',
  },
  expenseRowEditing: {
    borderColor: '#2563eb',
  },
  expenseAmount: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fbbf24',
  },
  expenseCategory: {
    fontSize: 14,
    color: '#e5e7eb',
  },
  expenseNote: {
    fontSize: 12,
    color: '#9ca3af',
  },
  expenseDate: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
  },
  delete: {
    color: '#f87171',
    fontSize: 20,
    marginLeft: 12,
  },
  empty: {
    color: '#9ca3af',
    marginTop: 16,
    textAlign: 'center',
  },
  editActionsRow: {
    marginTop: 6,
  },
  footer: {
    textAlign: 'center',
    color: '#6b7280',
    marginTop: 8,
    fontSize: 12,
  },
});
