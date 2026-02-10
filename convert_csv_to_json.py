import pandas as pd
import json

# Load CSV files
print("Converting CSV files to JSON...")
grip_df = pd.read_csv('grip_force_data.csv')
racquet_df = pd.read_csv('racquet_imu_data.csv')
hand_df = pd.read_csv('hand_imu_data.csv')

# Convert to JSON
grip_data = grip_df.to_dict('records')
racquet_data = racquet_df.to_dict('records')
hand_data = hand_df.to_dict('records')

# Save as JSON
with open('grip_force_data.json', 'w') as f:
    json.dump(grip_data, f)

with open('racquet_imu_data.json', 'w') as f:
    json.dump(racquet_data, f)

with open('hand_imu_data.json', 'w') as f:
    json.dump(hand_data, f)

print("Conversion complete!")
print(f"Grip force: {len(grip_data)} samples")
print(f"Racquet IMU: {len(racquet_data)} samples")
print(f"Hand IMU: {len(hand_data)} samples")

